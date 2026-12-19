// Пробный мод My Summer Car для обучения ULTIMA: строки, которые видит игрок, и технические
// (имена объектов игры, ключи сохранения), чтобы показать, как ULTIMA их различает.
// Без MSCLoader и Unity: их вызовы заменены заглушками с теми же именами (внизу), по ним
// классификатор ULTIMA узнаёт, куда идёт строка. В игру пробный мод не ставится.
// Сборка — scripts/build-sample.mjs (csc из .NET Framework 4, есть в каждой Windows).
using System.Reflection;

[assembly: AssemblyTitle("UltimaSample")]
[assembly: AssemblyDescription("A small practice mod for the ULTIMA tutorial.")]
[assembly: AssemblyProduct("ULTIMA Sample")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace UltimaSample
{
    using MSCLoader;
    using UnityEngine;

    public class UltimaSample
    {
        private int cups;

        public void OnLoad()
        {
            GameObject.Find("PLAYER");
            GameObject.Find("SATSUMA(557kg, 248)");
            GameObject.Find("GUI/Indicators/Interaction");
            cups = PlayerPrefs.GetInt("UltimaSample_cups");
        }

        public void ModSettings()
        {
            Settings.AddHeader("Coffee thermos");
            Settings.AddText("A thermos of coffee that keeps you awake on long drives.");
            Settings.AddCheckBox("Show the cup counter");
        }

        public void OnGUI()
        {
            GUI.Label("Drink coffee");
            GUI.Label(string.Format("Cups today: {0}", cups));
        }

        public void Drink(bool hot, bool empty)
        {
            if (empty)
            {
                ModUI.ShowMessage("The thermos is empty. Refill it at Teimo's shop for 15 mk.");
                return;
            }
            if (hot)
            {
                ModUI.ShowMessage("The coffee is too hot to drink.");
                return;
            }
            cups++;
            PlayerPrefs.SetInt("UltimaSample_cups", cups);
            ModUI.ShowMessage(cups > 3 ? "Too much coffee. Your heart is racing!" : "You feel awake again.");
        }
    }
}

namespace UnityEngine
{
    public static class GameObject { public static object Find(string name) { return null; } }
    public static class PlayerPrefs
    {
        public static int GetInt(string key) { return 0; }
        public static void SetInt(string key, int value) { }
    }
    public static class GUI { public static void Label(string text) { } }
}

namespace MSCLoader
{
    public static class Settings
    {
        public static void AddHeader(string text) { }
        public static void AddText(string text) { }
        public static void AddCheckBox(string text) { }
    }
    public static class ModUI { public static void ShowMessage(string text) { } }
}
