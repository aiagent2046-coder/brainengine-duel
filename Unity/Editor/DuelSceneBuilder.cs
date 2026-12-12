using System;
using System.IO;
using BrainEngine.Duel.Demo;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace BrainEngine.Duel.Editor
{
    public static class DuelSceneBuilder
    {
        public const string ScenePath = "Assets/BrainEngineDuel/Scenes/BrainEngineDuel.unity";

        [MenuItem("BrainEngine Duel/1. Create or open arena")]
        public static void CreateOrOpen()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            if (File.Exists(ProjectPath(ScenePath))) EditorSceneManager.OpenScene(ScenePath);
            else Create();
            Selection.activeObject = UnityEngine.Object.FindObjectOfType<BrainEngineDuelDemo>();
        }

        private static void Create()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ProjectPath(ScenePath)));
            AssetDatabase.Refresh();
            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var camera = new GameObject("Arena Camera").AddComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color32(9, 15, 30, 255);
            camera.orthographic = true;
            camera.transform.position = new Vector3(0, 0, -10);
            new GameObject("BrainEngine Duel").AddComponent<BrainEngineDuelDemo>();
            if (!EditorSceneManager.SaveScene(scene, ScenePath))
                throw new InvalidOperationException("Could not save the arena scene.");
            AssetDatabase.Refresh();
            Debug.Log("BrainEngine Duel: scene saved. Press Play to enter the arena.");
        }

        [MenuItem("BrainEngine Duel/2. Build/Linux x86_64")]
        public static void BuildLinux() => Build(BuildTarget.StandaloneLinux64, "Builds/Linux/BrainEngineDuel.x86_64");

        [MenuItem("BrainEngine Duel/2. Build/Windows x86_64")]
        public static void BuildWindows() => Build(BuildTarget.StandaloneWindows64, "Builds/Windows/BrainEngineDuel.exe");

        private static void Build(BuildTarget target, string output)
        {
            if (!BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.Standalone, target))
                throw new InvalidOperationException("Install this platform's Unity Build Support module in Unity Hub first: " + target);
            if (!File.Exists(ProjectPath(ScenePath)))
            {
                if (!Application.isBatchMode && !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
                Create();
            }
            output = ProjectPath(output);
            Directory.CreateDirectory(Path.GetDirectoryName(output));
            BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = output,
                target = target,
                options = BuildOptions.None
            });
            if (report.summary.result != BuildResult.Succeeded)
                throw new InvalidOperationException("BrainEngine Duel build failed: " + report.summary.result);
            Debug.Log("BrainEngine Duel build succeeded: " + Path.GetFullPath(output));
        }

        private static string ProjectPath(string relative) =>
            Path.GetFullPath(Path.Combine(Application.dataPath, "..", relative));
    }
}
