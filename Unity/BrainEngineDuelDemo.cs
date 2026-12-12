using System;
using UnityEngine;

namespace BrainEngine.Duel.Demo
{
    /// <summary>Original asset-free arena. Its view never reveals a pending rival response.</summary>
    public sealed class BrainEngineDuelDemo : MonoBehaviour
    {
        private const float Width = 1200, Height = 800;
        private static readonly Color Ink = new Color32(9, 15, 30, 255);
        private static readonly Color Panel = new Color32(20, 31, 49, 255);
        private static readonly Color Muted = new Color32(148, 169, 194, 255);
        private static readonly Color Cyan = new Color32(94, 226, 244, 255);
        private static readonly Color Orange = new Color32(255, 166, 91, 255);
        private static readonly string[] Names = { "Удар", "Блок", "Уклонение", "Лечение", "Фокус" };
        private static readonly string[] Buttons = { "1   УДАР", "2   БЛОК", "3   УКЛОНЕНИЕ", "4   ЛЕЧЕНИЕ", "5   ФОКУС" };
        private static readonly string[] Hints = { "Против уклонения", "Против удара", "Против блока", "+12 HP", "+4 HP · готовит лечение" };
        [SerializeField, Min(0)] private int seed = 41, reactionTicks = 6;
        [SerializeField] private bool logDecisions;
        private int _counters, _wrongCounters;
        private DuelArena _arena;
        private bool _adaptive = true, _analysis, _hasResult;
        private long _tick;
        private float _impact, _submittedAt;
        private int _beforePlayer, _beforeRival;
        private string _round, _score, _healthPlayer, _healthRival, _readiness, _status, _detail, _result;
        private string _playerMove = "ГОТОВ", _rivalMove = "ГОТОВ";
        private GUIStyle _title, _heading, _body, _small, _button, _center;

        private void Awake()
        {
            Application.targetFrameRate = 60;
            ResetMatch();
        }

        private void ResetMatch()
        {
            _arena = new DuelArena(seed: (uint)seed, adaptive: _adaptive, reactionTicks: reactionTicks);
            _hasResult = false;
            _counters = _wrongCounters = 0;
            _impact = 0;
            _result = "Выберите действие. Соперник уже принял своё решение.";
            _playerMove = _rivalMove = "ГОТОВ";
            Refresh();
        }

        private void Update()
        {
            _tick = (long)(Time.realtimeSinceStartupAsDouble * 20.0);
            _impact = Mathf.Max(0, _impact - Time.unscaledDeltaTime * 1.8f);
            if (!_arena.Pending || !_arena.Resolve(_tick)) return;
            _hasResult = true;
            DuelTurn turn = _arena.LastTurn;
            if (turn.IsCounter)
            {
                _counters++;
                if (turn.Forecast.TopAction != _arena.LastPlayerAction) _wrongCounters++;
            }
            if (logDecisions)
            {
                int settled = _arena.RoundOver ? _arena.Turn : _arena.Turn - 1;
                Debug.Log($"Duel #{turn.Number} round={_arena.Round} turn={settled} near={turn.Context.Near} " +
                    $"ready={turn.Context.AbilityReady} forecast={turn.Forecast.TopAction} p={turn.Forecast.TopProbability:G6} " +
                    $"zone={turn.Decision.Zone} response={turn.Response} reason={turn.Reason} actual={_arena.LastPlayerAction} " +
                    $"hp={_arena.PlayerHp}/{_arena.RivalHp} counters={_counters} wrong={_wrongCounters} " +
                    $"wrongPerCounter={(_counters == 0 ? "n/a" : ((double)_wrongCounters / _counters).ToString("P1"))} " +
                    $"wrongPerTurn={(double)_wrongCounters / turn.Number:P1}");
            }
            _impact = 1;
            _playerMove = Names[(int)_arena.LastPlayerAction];
            _rivalMove = Names[(int)_arena.LastTurn.Response];
            int p = _arena.PlayerHp - _beforePlayer, r = _arena.RivalHp - _beforeRival;
            _result = "Вы: " + _playerMove + "  /  Соперник: " + _rivalMove +
                "       HP: " + Signed(p) + " / " + Signed(r);
            Refresh();
        }

        private static string Signed(int number) => number > 0 ? "+" + number : number.ToString();

        private void Submit(DuelAction action)
        {
            if (_arena.Pending || _arena.RoundOver) return;
            _tick = (long)(Time.realtimeSinceStartupAsDouble * 20.0);
            _beforePlayer = _arena.PlayerHp;
            _beforeRival = _arena.RivalHp;
            if (!_arena.Submit(action, _tick)) return;
            _submittedAt = Time.unscaledTime;
            _playerMove = Names[(int)action];
            _rivalMove = "РЕШЕНИЕ ЗАКРЫТО";
            Refresh();
        }

        private void Refresh()
        {
            _round = "РАУНД " + _arena.Round + " / 3    ·    ХОД " + _arena.Turn + " / 12";
            _score = "ПОБЕДЫ   " + _arena.PlayerWins + " : " + _arena.RivalWins;
            _healthPlayer = _arena.PlayerHp + " / 100";
            _healthRival = _arena.RivalHp + " / 100";
            _readiness = _arena.Cooldown == 0 ? "Лечение готово" : "Лечение: через " + _arena.Cooldown + " х.";
            _status = _arena.Pending ? "ОБМЕН УДАРАМИ…" : _arena.Finished ? "СЕРИЯ ЗАВЕРШЕНА" :
                _arena.RoundOver ? "РАУНД ЗАВЕРШЁН" : "ВАШ ХОД";
            if (!_hasResult) { _detail = "Разбор появится после первого завершённого хода."; return; }
            DuelTurn turn = _arena.LastTurn;
            string zone = turn.Decision.Zone == CounterZone.Counter ? "контратака" :
                turn.Decision.Zone == CounterZone.Mixed ? "смешанная" : "обычная";
            _detail = "ПРОШЛЫЙ ХОД " + turn.Number + "   ·   Прогноз: " + Names[(int)turn.Forecast.TopAction] +
                " (" + turn.Forecast.TopProbability.ToString("P0") + ")   ·   Зона: " + zone +
                "\nКонтратака по прогнозу исполнена: " + (turn.IsCounter ? "да" : "нет") +
                ". Ответ был зафиксирован до вашего выбора.";
        }

        private void Styles()
        {
            if (_body != null) return;
            _body = new GUIStyle(GUI.skin.label) { fontSize = 17, wordWrap = true };
            _body.normal.textColor = Color.white;
            _title = new GUIStyle(_body) { fontSize = 31, fontStyle = FontStyle.Bold };
            _heading = new GUIStyle(_body) { fontSize = 21, fontStyle = FontStyle.Bold };
            _small = new GUIStyle(_body) { fontSize = 14 };
            _small.normal.textColor = Muted;
            _center = new GUIStyle(_heading) { alignment = TextAnchor.MiddleCenter };
            _button = new GUIStyle(_body) { alignment = TextAnchor.MiddleCenter, fontStyle = FontStyle.Bold };
            _button.hover.textColor = Cyan;
            _button.active.textColor = Orange;
        }

        private void OnGUI()
        {
            if (_arena == null) return;
            Styles();
            Matrix4x4 oldMatrix = GUI.matrix;
            Color oldColor = GUI.color;
            bool oldEnabled = GUI.enabled;
            float scale = Mathf.Min(Screen.width / Width, Screen.height / Height);
            Fill(new Rect(0, 0, Screen.width, Screen.height), Ink);
            GUI.matrix = Matrix4x4.TRS(new Vector3((Screen.width - Width * scale) / 2,
                (Screen.height - Height * scale) / 2), Quaternion.identity, new Vector3(scale, scale, 1));
            try
            {
                HandleKeys();
                Label(32, 22, 600, 43, "BrainEngine Duel", _title);
                Label(34, 68, 650, 23, "НОЧНАЯ АРЕНА  /  ТРИ РАУНДА  /  ОДИН СОПЕРНИК", _small);
                if (Button(new Rect(862, 28, 142, 43), _adaptive ? "РЕЖИМ B" : "РЕЖИМ A", Panel))
                { _adaptive = !_adaptive; ResetMatch(); }
                if (Button(new Rect(1020, 28, 148, 43), "СНАЧАЛА", Panel)) ResetMatch();
                Label(862, 76, 310, 24, "Смена режима начинает новую серию", _small);
                DrawArena();
                Label(34, 418, 800, 28, _status, _heading);
                Label(34, 452, 1130, 30, _result, _body);
                DrawControls();
                DrawInfo();
            }
            finally { GUI.matrix = oldMatrix; GUI.color = oldColor; GUI.enabled = oldEnabled; }
        }

        private void HandleKeys()
        {
            Event ev = Event.current;
            if (ev.type != EventType.KeyDown || ev.alt || ev.control || ev.command) return;
            int key = (int)ev.keyCode - (int)KeyCode.Alpha1;
            if (key >= 0 && key < 5 && !_arena.Pending && !_arena.RoundOver)
            { Submit((DuelAction)key); ev.Use(); }
        }

        private void DrawArena()
        {
            Fill(new Rect(32, 110, 1136, 294), Panel);
            Fill(new Rect(32, 110, 1136, 3), Cyan);
            Label(53, 129, 600, 27, _round, _small);
            Label(945, 129, 200, 27, _score, _small);
            // Original skyline and signal lights, all integer rectangles, no imported assets.
            for (int i = 0; i < 19; i++)
            {
                int height = 30 + (i * 31 % 68);
                Fill(new Rect(42 + i * 60, 335 - height, 43, height), new Color32(26, 42, 62, 255));
                Fill(new Rect(52 + i * 60, 343 - height, 5, 4), i % 3 == 0 ? Orange : Muted);
            }
            Fill(new Rect(32, 335, 1136, 69), new Color32(11, 22, 37, 255));
            for (int i = 0; i < 24; i++) Fill(new Rect(34 + i * 49, 365, 28, 2), new Color32(43, 66, 84, 255));
            Health(56, 162, _arena.PlayerHp, _healthPlayer, "ВЫ / CYAN-01", Cyan);
            Health(820, 162, _arena.RivalHp, _healthRival, "СОПЕРНИК / EMBER-02", Orange);
            float pulse = _arena.Pending ? Mathf.Sin((Time.unscaledTime - _submittedAt) * 30) * 4 : 0;
            Robot(247 + pulse, 229, false, Cyan, _impact);
            Robot(882 - pulse, 229, true, Orange, _impact);
            Label(455, 218, 290, 43, "VS", _center);
            Label(432, 267, 335, 27, _arena.Near ? "БЛИЖНЯЯ ДИСТАНЦИЯ" : "ДАЛЬНЯЯ ДИСТАНЦИЯ", _small);
            Label(163, 369, 300, 26, _playerMove, _small);
            Label(807, 369, 320, 26, _rivalMove, _small);
        }

        private void DrawControls()
        {
            bool available = !_arena.Pending && !_arena.RoundOver;
            for (int i = 0; i < 5; i++)
            {
                GUI.enabled = available && (i != 3 || _arena.Cooldown == 0);
                if (Button(new Rect(32 + i * 231, 498, 212, 55), Buttons[i], Panel)) Submit((DuelAction)i);
                Label(36 + i * 231, 560, 215, 25, i == 3 ? _readiness : Hints[i], _small);
            }
            GUI.enabled = true;
            if (!_arena.RoundOver) return;
            string message = _arena.Finished ? (_arena.PlayerWins > _arena.RivalWins ? "ПОБЕДА В СЕРИИ" :
                _arena.PlayerWins < _arena.RivalWins ? "СОПЕРНИК ПОБЕДИЛ" : "НИЧЬЯ В СЕРИИ") : "ПЕРЕРЫВ МЕЖДУ РАУНДАМИ";
            Fill(new Rect(300, 230, 600, 133), Ink);
            Label(315, 240, 570, 38, message, _center);
            if (Button(new Rect(400, 290, 400, 48), _arena.Finished ? "НОВАЯ СЕРИЯ" : "СЛЕДУЮЩИЙ РАУНД", Panel))
            {
                if (_arena.Finished) ResetMatch();
                else if (_arena.NextRound(_tick))
                {
                    _result = _adaptive ? "Новый раунд. Соперник сохраняет изученные привычки." :
                        "Новый раунд. Соперник продолжает выбранную стратегию.";
                    _playerMove = _rivalMove = "ГОТОВ";
                    Refresh();
                }
            }
        }

        private void DrawInfo()
        {
            Fill(new Rect(32, 606, 1136, 160), Panel);
            Label(50, 619, 880, 48,
                "Удар ловит уклонение, лечение и фокус. Блок останавливает удар. Уклонение обходит блок.\nЛечение: +12 HP, общее восстановление 3 хода. Фокус: +4 HP и готовит лечение. Удар прерывает их.", _small);
            if (Button(new Rect(885, 677, 265, 36), _analysis ? "СКРЫТЬ РАЗБОР" : "РАЗОБРАТЬ ПРОШЛЫЙ ХОД", Ink)) _analysis = !_analysis;
            Label(50, 677, 820, 75, _analysis ? _detail :
                "Меняйте привычки, пробуйте серии и финты. Три раунда по 12 обменов.\nКлавиши 1–5 или кнопки. Прогноз текущего хода закрыт.", _small);
            Label(34, 777, 1130, 20, "ЛОКАЛЬНАЯ ИГРА    ·    БЕЗ СЕТИ И LLM    ·    A / B — одинаковые правила, разные соперники", _small);
        }

        private void Health(float x, float y, int hp, string value, string name, Color color)
        {
            Label(x, y, 290, 24, name, _small);
            Fill(new Rect(x, y + 29, 292, 13), Ink);
            Fill(new Rect(x, y + 29, 292 * Mathf.Clamp01(hp / 100f), 13), color);
            Label(x + 205, y - 1, 100, 24, value, _body);
        }

        private static void Robot(float x, float y, bool flip, Color color, float impact)
        {
            x += (flip ? 1 : -1) * impact * 9;
            Fill(new Rect(x - 14, y + 98, 103, 8), new Color32(3, 10, 22, 255));
            Fill(new Rect(x + 13, y, 48, 30), color);
            Fill(new Rect(x + 19, y + 9, 36, 10), Ink);
            Fill(new Rect(x + (flip ? 24 : 39), y + 11, 10, 5), Color.white);
            Fill(new Rect(x + 8, y + 35, 58, 38), color);
            Fill(new Rect(x + 25, y + 45, 25, 14), Ink);
            Fill(new Rect(x + 32, y + 48, 11, 8), Color.white);
            Fill(new Rect(x - 8, y + 36, 12, 39), color);
            Fill(new Rect(x + 70, y + 36, 12, 39), color);
            Fill(new Rect(x + 13, y + 78, 17, 23), color);
            Fill(new Rect(x + 45, y + 78, 17, 23), color);
            Fill(new Rect(x + 33, y - 11, 6, 11), color);
            Fill(new Rect(x + 29, y - 16, 14, 5), Color.white);
        }

        private bool Button(Rect rect, string text, Color color)
        {
            Fill(rect, GUI.enabled ? color : Ink);
            Fill(new Rect(rect.x, rect.yMax - 2, rect.width, 2), GUI.enabled ? Cyan : Muted);
            return GUI.Button(rect, text, _button);
        }

        private static void Label(float x, float y, float width, float height, string text, GUIStyle style) =>
            GUI.Label(new Rect(x, y, width, height), text, style);

        private static void Fill(Rect rect, Color color)
        {
            Color previous = GUI.color;
            GUI.color = color;
            GUI.DrawTexture(rect, Texture2D.whiteTexture);
            GUI.color = previous;
        }
    }
}
