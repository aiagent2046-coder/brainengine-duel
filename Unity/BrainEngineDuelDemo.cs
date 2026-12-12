using System.Collections.Generic;
using UnityEngine;

namespace BrainEngine.Duel.Demo
{
    /// <summary>Independent 60 Hz combat clock, IMGUI input and an asset-free arcade stage.</summary>
    public sealed class BrainEngineDuelDemo : MonoBehaviour
    {
        private const int Width = 1200, Height = 720, Floor = 510;
        private const float Frame = 1f / ArcadeFight.TicksPerSecond;
        private const FightInput Holds = FightInput.Left | FightInput.Right | FightInput.Guard;
        private static readonly Color Ink = new Color32(8, 12, 23, 255);
        private static readonly Color Panel = new Color32(23, 31, 50, 255);
        private static readonly Color Steel = new Color32(69, 81, 107, 255);
        private static readonly Color Silver = new Color32(189, 208, 229, 255);
        private static readonly Color Cyan = new Color32(74, 239, 227, 255);
        private static readonly Color Amber = new Color32(255, 177, 88, 255);
        private static readonly Color Fire = new Color32(255, 109, 51, 255);
        private static readonly Color Mint = new Color32(114, 255, 159, 255);

        private enum ScreenState { Intro, Playing, Pause, Score }

        [SerializeField, Min(0)] private int seed = 41;
        [SerializeField] private bool adaptive = true;

        private readonly HashSet<KeyCode> _down = new HashSet<KeyCode>();
        private ArcadeFight _fight;
        private ScreenState _state;
        private FightInput _held, _pointer, _queued;
        private float _time;
        private GUIStyle _title, _heading, _body;
        private Impact _playerImpact, _rivalImpact;

        private struct Impact
        {
            internal int Tick;
            internal string Text;
            internal Color Color;

            internal void Record(int before, FighterState f, int tick)
            {
                int delta = f.Hp - before;
                if (delta == 0) return;
                Tick = tick;
                Text = (delta > 0 ? "+" : "") + delta + " HP";
                Color = delta > 0 ? Mint : Amber;
            }
        }
        private static bool Painting => Event.current.type == EventType.Repaint;

        private void Awake()
        {
            Application.targetFrameRate = 60;
            NewMatch();
        }

        private void NewMatch()
        {
            _fight = new ArcadeFight((uint)seed, adaptive);
            _playerImpact = _rivalImpact = default;
            SetState(ScreenState.Intro);
        }

        private void SetState(ScreenState next)
        {
            _state = next;
            _time = 0;
            _down.Clear();
            _held = _pointer = _queued = FightInput.None;
        }

        private void Continue()
        {
            if (_state == ScreenState.Score)
            {
                if (_fight.Finished) NewMatch();
                else _fight.NextRound();
                _playerImpact = _rivalImpact = default;
            }
            SetState(ScreenState.Playing);
        }

        private void OnApplicationFocus(bool focused)
        {
            if (!focused && _state == ScreenState.Playing) SetState(ScreenState.Pause);
        }

        private void Update()
        {
            if (_state != ScreenState.Playing) return;
            _time += Mathf.Min(Time.unscaledDeltaTime, .15f);
            while (_time >= Frame)
            {
                _time -= Frame;
                int ownHp = _fight.Player.Hp, rivalHp = _fight.Rival.Hp;
                _fight.Step(_held | _pointer | _queued);
                _playerImpact.Record(ownHp, _fight.Player, _fight.Tick);
                _rivalImpact.Record(rivalHp, _fight.Rival, _fight.Tick);
                _queued = FightInput.None;
                if (_fight.RoundOver)
                {
                    SetState(ScreenState.Score);
                    break;
                }
            }
        }

        private static FightInput Map(KeyCode key) => key switch
        {
            KeyCode.A or KeyCode.LeftArrow => FightInput.Left,
            KeyCode.D or KeyCode.RightArrow => FightInput.Right,
            KeyCode.J or KeyCode.Alpha1 => FightInput.Punch,
            KeyCode.K or KeyCode.Alpha2 => FightInput.Kick,
            KeyCode.Space or KeyCode.Alpha3 => FightInput.Guard,
            KeyCode.L or KeyCode.Alpha4 => FightInput.Heal,
            _ => FightInput.None
        };

        // Read keyboard edges and mouse presses in OnGUI. Never simulate combat during a repaint.
        private void HandleInput()
        {
            Event e = Event.current;
            if (e.rawType == EventType.MouseUp || e.type == EventType.MouseLeaveWindow)
                _pointer = FightInput.None;
            if (e.type == EventType.KeyUp)
            {
                if (!_down.Remove(e.keyCode)) return;
                _held = FightInput.None;
                foreach (var key in _down) _held |= Map(key) & Holds;
                e.Use();
                return;
            }
            if (e.type != EventType.KeyDown || e.alt || e.control || e.command) return;
            KeyCode code = e.keyCode;
            if (code == KeyCode.None || _down.Contains(code)) return;
            if (code == KeyCode.P || code == KeyCode.Escape)
            {
                if (_state == ScreenState.Playing) SetState(ScreenState.Pause);
                else if (_state == ScreenState.Pause) Continue();
            }
            else if (code == KeyCode.Return && _state != ScreenState.Playing) Continue();
            else
            {
                FightInput move = Map(code);
                if (move == FightInput.None || _state != ScreenState.Playing) return;
                _held |= move & Holds;
                _queued |= move;
            }
            _down.Add(code);
            e.Use();
        }

        private void OnGUI()
        {
            if (_fight == null) return;
            if (_body == null)
            {
                _body = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter, fontSize = 17 };
                _body.normal.textColor = Color.white;
                _heading = new GUIStyle(_body) { fontSize = 22, fontStyle = FontStyle.Bold };
                _title = new GUIStyle(_heading) { fontSize = 36 };
            }
            Matrix4x4 previous = GUI.matrix;
            Color color = GUI.color;
            try
            {
                float scale = Mathf.Min(Screen.width / (float)Width, Screen.height / (float)Height);
                if (Painting) Box(0, 0, Screen.width, Screen.height, Ink);
                GUI.matrix = Matrix4x4.TRS(new Vector3((Screen.width - Width * scale) * .5f,
                    (Screen.height - Height * scale) * .5f, 0), Quaternion.identity, new Vector3(scale, scale, 1));
                HandleInput();
                if (Painting)
                {
                    float t = _fight.Tick / (float)ArcadeFight.TicksPerSecond;
                    Stage(t);
                    Fighter(_fight.Player, 1, Cyan, t);
                    Fighter(_fight.Rival, -1, Fire, t);
                    FloatImpact(_playerImpact, _fight.Player.X - 80);
                    FloatImpact(_rivalImpact, _fight.Rival.X + 80);
                    Health(_fight.Player, 24, "ВЕГА    /    ВЫ", _fight.PlayerWins, Cyan, false);
                    Health(_fight.Rival, 714, "ОНИКС    /    БОТ", _fight.RivalWins, Fire, true);
                    int seconds = (_fight.TicksLeft + ArcadeFight.TicksPerSecond - 1) / ArcadeFight.TicksPerSecond;
                    Text(500, 4, 200, 50, seconds.ToString("00"), _title, Color.white);
                    Text(500, 55, 200, 30, "РАУНД  " + _fight.Round, _body, Silver);
                    if (_state == ScreenState.Playing) Prompt();
                }
                if (_state == ScreenState.Playing) Controls();
                else Overlay();
            }
            finally
            {
                GUI.color = color;
                GUI.matrix = previous;
            }
        }

        private void FloatImpact(Impact impact, int x)
        {
            int age = _fight.Tick - impact.Tick;
            if (impact.Text == null || age >= 44) return;
            Text(Mathf.Clamp(x - 53, 0, Width - 106), 285 - age, 106, 34, impact.Text, _heading, impact.Color);
        }

        private void Health(FighterState f, int x, string name, int wins, Color color, bool reverse)
        {
            Text(x, 5, 462, 30, name + "      " + f.Hp + " HP", _heading, color);
            for (int i = 0; i < 2; i++)
                Box(x + (reverse ? 8 + i * 19 : 441 - i * 19), 14, 12, 12, wins > i ? Amber : Steel);
            Bar(x, 39, 462, 23, f.Hp / 100f, color, reverse);
            Bar(x, 67, 462, 10, f.Guard / 100f, Amber, reverse);
            Text(x, 79, 462, 27, "БЛОК  " + f.Guard + "     /     ЛЕЧЕНИЕ  " + f.Heals + " из 2", _body, Silver);
        }

        private void Prompt()
        {
            FighterState me = _fight.Player, foe = _fight.Rival;
            string message;
            Color color = Silver;
            float fraction = 0;
            if (me.CounterTicks > 0)
            {
                message = "БЛОК УДАЛСЯ     /     J или K  —  КОНТРАТАКА";
                color = Cyan;
                fraction = me.CounterTicks / 48f;
            }
            else if (Attacking(foe) && foe.Elapsed < foe.HitFrame)
            {
                message = foe.Action == ArcadeAction.Counter ? "ОТВЕТНЫЙ УДАР СОПЕРНИКА" :
                    "ЗАМАХ    /    ДЕРЖИТЕ ПРОБЕЛ ДЛЯ БЛОКА";
                color = Amber;
                fraction = 1 - foe.Elapsed / (float)foe.HitFrame;
            }
            else if (me.Action == ArcadeAction.Heal || foe.Action == ArcadeAction.Heal)
            {
                bool own = me.Action == ArcadeAction.Heal;
                message = own ? "ВОССТАНОВЛЕНИЕ    /    ПОПАДАНИЕ ПРЕРВЁТ ЛЕЧЕНИЕ" :
                    "ОНИКС ЛЕЧИТСЯ    /    ПРЕРВИТЕ УДАРОМ";
                color = Mint;
                fraction = Phase(own ? me : foe);
            }
            else if (foe.CounterTicks > 0) { message = "ОНИКС ОТБИЛ УДАР    /    ВОЗМОЖЕН ОТВЕТ"; color = Fire; }
            else if (me.Action == ArcadeAction.Recoil) message = "УДАР ОТРАЖЁН";
            else if (me.Action == ArcadeAction.Stun) message = "ВЫ ПРОПУСТИЛИ УДАР";
            else if (me.Action == ArcadeAction.Guard) message = "БЛОК    /    ОТПУСТИТЕ ПРОБЕЛ ДЛЯ ПОДЗАРЯДКИ";
            else if (foe.Action == ArcadeAction.Guard) message = "ОНИКС В БЛОКЕ    /    ПРОЧНОСТЬ БЛОКА ОГРАНИЧЕНА";
            else if (foe.X - me.X > 300) message = "D  —  СОКРАТИТЬ ДИСТАНЦИЮ";
            else message = "J  —  БЫСТРЫЙ УДАР      /      K  —  СИЛЬНЫЙ УДАР";
            Box(0, 545, Width, 56, Ink);
            Text(30, 547, 1140, 42, message, _heading, color);
            if (fraction > 0) Bar(350, 590, 500, 7, fraction, color);
        }

        private void Controls()
        {
            bool counter = _fight.Player.CounterTicks > 0;
            MoveButton(14, 112, FightInput.Left, "A", "Влево", Cyan);
            MoveButton(134, 112, FightInput.Right, "D", "Вправо", Cyan);
            MoveButton(254, 171, FightInput.Punch, "J  /  1", counter ? "Контрудар" : "Рукой  10", counter ? Amber : Cyan);
            MoveButton(433, 171, FightInput.Kick, "K  /  2", counter ? "Контрудар" : "Ногой  17", counter ? Amber : Fire);
            MoveButton(612, 214, FightInput.Guard, "ПРОБЕЛ  /  3", "Держать блок", Amber);
            MoveButton(834, 190, FightInput.Heal, "L  /  4", "Лечение  +24", Mint);
            if (Button(new Rect(1032, 613, 154, 86), "P  /  Пауза")) SetState(ScreenState.Pause);
        }

        private void MoveButton(int x, int width, FightInput move, string key, string name, Color color)
        {
            Rect hit = new Rect(x, 613, width, 86);
            Event e = Event.current;
            if (e.type == EventType.MouseDown && e.button == 0 && hit.Contains(e.mousePosition))
            {
                _pointer = move & Holds;
                _queued |= move;
                e.Use();
            }
            if (!Painting) return;
            bool active = ((_held | _pointer | _queued) & move) != 0;
            if (move == FightInput.Heal && (_fight.Player.Heals == 0 || _fight.Player.Hp == 100))
            {
                name = _fight.Player.Heals == 0 ? "Нет зарядов" : "Здоровье 100";
                color = Silver;
            }
            Box(x, 613, width, 86, active ? Steel : Panel);
            Box(x, 613, width, 4, color);
            Text(x, 625, width, 30, key, _heading, color);
            Text(x, 657, width, 30, name, _body, Color.white);
        }

        private void Overlay()
        {
            bool score = _state == ScreenState.Score;
            string next = _state == ScreenState.Intro ? "Начать бой" : _state == ScreenState.Pause ? "Продолжить" :
                _fight.Finished ? "Новая серия" : "Следующий раунд";
            if (Painting)
            {
                Box(0, 112, 1200, 608, new Color(0, 0, .04f, .55f));
                Box(230, 184, 740, 365, Ink);
                Box(230, 184, 740, 4, Amber);
                Text(235, 200, 730, 45, score ? "Раунды    " + _fight.PlayerWins + "  :  " + _fight.RivalWins :
                    "BRAINENGINE DUEL", _heading, Amber);
                if (score)
                {
                    int lead = _fight.Finished ? _fight.PlayerWins - _fight.RivalWins : _fight.Player.Hp - _fight.Rival.Hp;
                    Text(240, 260, 720, 60, lead == 0 ? "Ничья" : lead > 0 ? "Вы победили" : "Оникс победил",
                        _title, lead < 0 ? Fire : Cyan);
                    Text(240, 346, 720, 38, _fight.Finished ? "Серия завершена" : "Раунд завершён", _heading, Silver);
                }
                else
                {
                    Text(240, 243, 720, 52, _state == ScreenState.Pause ? "Пауза" : "Блок и контратака", _title, Cyan);
                    Text(240, 307, 720, 30, "A / D — движение.  J — удар рукой.  K — ногой.", _body, Color.white);
                    Text(240, 340, 720, 30, "При замахе держите пробел. После блока нажмите J или K за 0,8 с.", _body, Amber);
                    Text(240, 373, 720, 30, "L — восстановить до 24 HP. Попадание прерывает лечение обоих бойцов.", _body, Mint);
                    Text(240, 406, 720, 30, "До двух побед за три раунда. Время вышло — побеждает боец с большим HP.", _body, Silver);
                }
            }
            bool restart = _state != ScreenState.Intro;
            if (Button(new Rect(restart ? 285 : 405, 455, 390, 65), next + "    /    Enter")) { Continue(); return; }
            if (restart && Button(new Rect(692, 455, 220, 65), "Сначала")) NewMatch();
        }

        private bool Button(Rect rect, string name)
        {
            if (Painting)
            {
                Box(rect.x, rect.y, rect.width, rect.height, rect.Contains(Event.current.mousePosition) ? Steel : Panel);
                Text(rect.x, rect.y, rect.width, rect.height, name, _heading, Cyan);
            }
            return GUI.Button(rect, GUIContent.none, GUIStyle.none);
        }

        private static bool Attacking(FighterState f) =>
            f.Action == ArcadeAction.Punch || f.Action == ArcadeAction.Kick || f.Action == ArcadeAction.Counter;

        private static float Phase(FighterState f) => Mathf.Clamp01(f.Elapsed / (float)Mathf.Max(1, f.Duration));

        // Local fighter coordinates use the feet as the origin. The same poses face either way.
        private static void Fighter(FighterState f, int direction, Color armor, float t)
        {
            Matrix4x4 original = GUI.matrix;
            GUI.matrix *= Matrix4x4.TRS(new Vector3(f.X, Floor, 0), Quaternion.identity, new Vector3(direction, 1, 1));
            Box(-82, 0, 166, 7, Ink);
            if (f.Action == ArcadeAction.Knockout)
                GUI.matrix *= Matrix4x4.TRS(new Vector3(0, -22, 0), Quaternion.Euler(0, 0, -87), Vector3.one);
            float wave = Mathf.Sin(t * 16);
            bool guard = f.Action == ArcadeAction.Guard;
            bool heal = f.Action == ArcadeAction.Heal;
            bool kick = f.Action == ArcadeAction.Kick;
            bool counter = f.Action == ArcadeAction.Counter;
            float walk = f.Action == ArcadeAction.Walk ? wave : 0;
            float wind = 0, hit = 0;
            if (Attacking(f))
            {
                float progress = f.Elapsed / (float)Mathf.Max(1, f.HitFrame);
                wind = Mathf.Sin(Mathf.PI * Mathf.Clamp01(progress));
                hit = progress < 1 ? Mathf.SmoothStep(0, 1, (progress - .64f) / .36f) :
                    1 - Mathf.SmoothStep(0, 1, (f.Elapsed - f.HitFrame) / (float)Mathf.Max(1, f.Duration - f.HitFrame));
            }
            float recoil = f.Action == ArcadeAction.Stun || f.Action == ArcadeAction.Recoil ? 1 - Phase(f) : 0;
            float rise = (guard ? 12 : heal ? 31 : 0) + wind * 5 + Mathf.Sin(t * 4 + direction) * 3;
            float lean = 4 - wind * 13 - recoil * 37 + (kick ? -17 : 19) * hit;
            var hip = new Vector2(0, -100 + rise);
            var shoulder = new Vector2(lean, hip.y - 65);
            var foot = new Vector2(55 + walk * 24, -5);
            var knee = new Vector2(56 + walk * 13, -54 + rise * .55f);
            if (kick)
            {
                knee += new Vector2(27 * hit, -wind * 32 - hit * 62);
                foot += new Vector2(122 * hit, -wind * 25 - hit * 142);
            }
            Leg(hip, knee, foot, armor);
            Leg(hip, new Vector2(-37 - walk * 12, -53 + rise * .6f),
                new Vector2(-52 - walk * 24, -5 - Mathf.Max(0, walk) * 10), armor);
            // Neck scarf, layered vest, sash and helmet.
            Line(shoulder.x, shoulder.y - 9, -60, shoulder.y - 1, 13, armor);
            Line(-60, shoulder.y - 1, -108, shoulder.y + Mathf.Sin(t * 6) * 10, 9, armor);
            Limb(hip, shoulder, 61, Ink);
            Limb(hip, shoulder, 52, Panel);
            Limb(hip + new Vector2(6, 0), shoulder + new Vector2(14, 0), 14, armor);
            Box(-34, hip.y - 8, 68, 14, Ink);
            Box(-30, hip.y - 7, 60, 7, armor);
            Box(2, hip.y - 9, 12, 11, Silver);
            float x = shoulder.x, y = shoulder.y;
            Box(x - 23, y - 55, 52, 50, Ink);
            Box(x - 16, y - 60, 36, 8, Ink);
            Box(x - 17, y - 54, 39, 11, armor);
            Box(x - 10, y - 52, 25, 3, Silver);
            Box(x + 1, y - 37, 31, 6, armor);
            Box(x + 14, y - 37, 11, 4, Color.white);
            Box(x - 12, y - 26, 39, 17, direction == 1 ? Steel : Panel);
            Box(x + 3, y - 23, 21, 4, armor);
            Box(x - 18, y - 8, 48, 7, armor);
            // Animate a withdrawn fist on wind-up, then extend through the impact frame.
            float reach = kick ? 0 : hit;
            Vector2 fist = new Vector2(77 + reach * 73 - wind * 42, y - 9 - reach * 5);
            Vector2 forearm = new Vector2(32 - wind * 44 + reach * 39, y + 33 - reach * 40);
            Arm(shoulder, forearm, guard ? new Vector2(60, y - 28) : fist, armor);
            Arm(shoulder - new Vector2(21, 0), new Vector2(-24 + (guard ? 37 : 0), y + 46),
                new Vector2(guard ? 37 : 19, y + (guard ? -21 : 13)), armor);

            if (guard)
            {
                Line(68, y - 57, 96, y - 24, 6, Cyan);
                Line(96, y - 24, 96, y + 35, 6, Cyan);
                Line(96, y + 35, 68, y + 68, 6, Cyan);
            }
            if (heal)
            {
                for (int i = 0; i < 6; i++)
                {
                    float px = (i % 2 == 0 ? -70 : 80) + 10 * Mathf.Sin(t * 5 + i);
                    float py = -15 - Mathf.Repeat(t * 105 + i * 35, 204);
                    Box(px - 10, py - 3, 20, 6, Mint);
                    Box(px - 3, py - 10, 6, 20, Mint);
                }
            }
            if (wind > .1f)
                Box(fist.x - 7, fist.y - 25, 14, 8 + wind * 10, Amber);
            if (counter && hit > .35f)
                Line(32, y + 35, fist.x, fist.y, 10, Color.white);
            if (recoil > .55f)
            {
                for (int i = 0; i < 9; i++)
                {
                    float dx = Mathf.Cos(i * .7f), dy = Mathf.Sin(i * .7f);
                    Line(47 + dx * 13, y + dy * 13, 47 + dx * 54, y + dy * 54, 5, Amber);
                }
            }
            GUI.matrix = original;
            string status = f.Action switch
            {
                ArcadeAction.Heal => "ЛЕЧЕНИЕ",
                ArcadeAction.Counter => "КОНТРУДАР",
                ArcadeAction.Guard => "БЛОК",
                ArcadeAction.Knockout => "НОКАУТ",
                ArcadeAction.Punch when f.Elapsed < f.HitFrame => "УДАР РУКОЙ",
                ArcadeAction.Kick when f.Elapsed < f.HitFrame => "УДАР НОГОЙ",
                _ => null
            };
            if (status == null) return;
            float cx = Mathf.Clamp(f.X, 87, Width - 87);
            int top = direction == 1 ? 191 : 142;
            Box(cx - 85, top, 170, 34, Ink);
            Text(cx - 85, top, 170, 34, status, _body, heal ? Mint : armor);
            if (heal || Attacking(f))
                Bar(cx - 85, top + 34, 170, 7, heal ? Phase(f) : f.Elapsed / (float)Mathf.Max(1, f.HitFrame),
                    heal ? Mint : Amber);
        }

        private static void Leg(Vector2 hip, Vector2 knee, Vector2 ankle, Color color)
        {
            Limb(hip, knee, 38, Ink);
            Limb(hip, knee, 28, Panel);
            Limb(knee, ankle, 28, Ink);
            Limb(knee, ankle, 16, Steel);
            Box(knee.x - 15, knee.y - 9, 30, 18, color);
            Box(ankle.x - 17, ankle.y - 14, 47, 19, Ink);
            Box(ankle.x - 16, ankle.y - 2, 44, 4, color);
        }

        private static void Arm(Vector2 start, Vector2 elbow, Vector2 fist, Color color)
        {
            Limb(start, elbow, 29, Ink);
            Limb(start, elbow, 20, Steel);
            Limb(elbow, fist, 28, Ink);
            Limb(elbow, fist, 20, color);
            Box(start.x - 18, start.y - 4, 36, 21, Ink);
            Box(start.x - 15, start.y - 4, 30, 8, color);
            Box(fist.x - 14, fist.y - 13, 32, 30, Ink);
            Box(fist.x - 10, fist.y - 10, 25, 21, color);
            Box(fist.x, fist.y - 9, 14, 6, Silver);
        }

        private static void Stage(float t)
        {
            for (int i = 0; i < 30; i++)
                Box(0, 105 + i * 12, Width, 13, Color.Lerp(Panel, Steel, i / 30f));
            for (int i = -67; i <= 67; i += 3)
            {
                float w = Mathf.Sqrt(67 * 67 - i * i);
                Box(600 - w, 253 + i, w * 2, 4, Silver);
            }
            for (int i = 0; i < 50; i++)
            {
                float x = i * 25;
                float summit = 357 + Mathf.Sin(i * .7f) * 29 + Mathf.Sin(i * 1.9f) * 12;
                Box(x, summit, 26, 455 - summit, Panel);
            }
            for (int side = 0; side < 2; side++)
            {
                float tower = side == 0 ? 160 : 1040;
                Box(tower - 3, 177, 6, 200, Ink);
                for (int i = 0; i < 4; i++)
                {
                    float y = 216 + i * 53, width = 61 + i * 14;
                    Box(tower - width * .57f, y + 10, width * 1.14f, 64, Ink);
                    for (int j = -2; j <= 2; j++) Box(tower + j * 13 - 3, y + 29, 6, 13, Amber);
                    Line(tower, y, tower - width, y + 17, 15, Ink);
                    Line(tower, y, tower + width, y + 17, 15, Ink);
                }
            }
            Box(0, 444, Width, 104, Panel);
            for (int i = -6; i <= 6; i++)
                Line(600 + i * 100, 444, 600 + i * 156, 545, 3, Ink);
            Box(0, 442, Width, 5, Steel);
            Box(0, 480, Width, 3, Ink);
            Box(0, 530, Width, 3, Ink);
            for (int i = 0; i < 36; i++)
            {
                float py = Mathf.Repeat(t * 29 + 51 * i, 290);
                Box((i * 137) % Width + 8 * Mathf.Sin(t + i), 458 - py, 3, 4, Amber);
            }
        }

        private static void Limb(Vector2 a, Vector2 b, float width, Color color) =>
            Line(a.x, a.y, b.x, b.y, width, color);

        private static void Line(float x, float y, float x2, float y2, float width, Color color)
        {
            Matrix4x4 matrix = GUI.matrix;
            float dx = x2 - x, dy = y2 - y;
            GUI.matrix *= Matrix4x4.TRS(new Vector3(x, y, 0),
                Quaternion.Euler(0, 0, Mathf.Atan2(dy, dx) * Mathf.Rad2Deg), Vector3.one);
            Box(-2, -width * .5f, Mathf.Sqrt(dx * dx + dy * dy) + 4, width, color);
            GUI.matrix = matrix;
        }

        private static void Bar(float x, float y, float width, float height, float fraction, Color color,
            bool reverse = false)
        {
            Box(x, y, width, height, Steel);
            float length = (width - 4) * Mathf.Clamp01(fraction);
            if (length > 0) Box(reverse ? x + width - length - 2 : x + 2, y + 2, length, height - 4, color);
        }

        private static void Box(float x, float y, float width, float height, Color color)
        {
            GUI.color = color;
            GUI.DrawTexture(new Rect(x, y, width, height), Texture2D.whiteTexture);
        }

        private static void Text(float x, float y, float width, float height, string value, GUIStyle style, Color color)
        {
            GUI.color = color;
            GUI.Label(new Rect(x, y, width, height), value, style);
        }
    }
}
