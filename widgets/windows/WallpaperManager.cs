using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace BlackboarderWidget;

public static class WallpaperManager
{
    [ComImport, Guid("C2CF3110-460E-4FC1-B9D0-8A1C0C9CC4BD")]
    private class CDesktopWallpaper { }

    [ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDesktopWallpaper
    {
        void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string? monitorID, [MarshalAs(UnmanagedType.LPWStr)] string wallpaper);
        [return: MarshalAs(UnmanagedType.LPWStr)]
        string GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string? monitorID);
        void GetMonitorDevicePathAt([MarshalAs(UnmanagedType.U4)] uint monitorIndex, [MarshalAs(UnmanagedType.LPWStr)] out string monitorID);
        [return: MarshalAs(UnmanagedType.U4)]
        uint GetMonitorDevicePathCount();
        void GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitorID, out System.Drawing.Rectangle displayRect);
        void SetBackgroundColor([MarshalAs(UnmanagedType.U4)] uint color);
        [return: MarshalAs(UnmanagedType.U4)]
        uint GetBackgroundColor();
        void SetPosition([MarshalAs(UnmanagedType.I4)] int position);
        [return: MarshalAs(UnmanagedType.I4)]
        int GetPosition();
        void SetSlideshow(IntPtr items);
        IntPtr GetSlideshow();
        void SetSlideshowOptions(int options, uint slideshowTick);
        void GetSlideshowOptions(out int options, out uint slideshowTick);
        void AdvanceSlideshow([MarshalAs(UnmanagedType.LPWStr)] string monitorID, [MarshalAs(UnmanagedType.I4)] int direction);
        void GetStatus(out int state);
        void Enable(bool enable);
    }

    internal static bool IsGeneratedWidgetImage(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        string name = Path.GetFileName(path);
        return name.StartsWith("lockscreen_widget", StringComparison.OrdinalIgnoreCase) ||
               name.StartsWith("desktop_widget", StringComparison.OrdinalIgnoreCase);
    }

    public static string GetCurrentDesktopWallpaper()
    {
        try
        {
            var desktop = (IDesktopWallpaper)new CDesktopWallpaper();
            string path = desktop.GetWallpaper(null);
            if (!string.IsNullOrWhiteSpace(path) && !IsGeneratedWidgetImage(path) && File.Exists(path))
            {
                return path;
            }
        }
        catch { }

        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop");
            if (key != null)
            {
                var val = key.GetValue("WallPaper") as string;
                if (!string.IsNullOrWhiteSpace(val) && !IsGeneratedWidgetImage(val) && File.Exists(val))
                {
                    return val;
                }
            }
        }
        catch { }

        if (File.Exists(AppConfig.OriginalWallpaperBackup))
        {
            return AppConfig.OriginalWallpaperBackup;
        }

        string transcoded = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            @"Microsoft\Windows\Themes\TranscodedWallpaper"
        );
        if (File.Exists(transcoded))
        {
            return transcoded;
        }

        return string.Empty;
    }

    public static void EnsureOriginalWallpaperBackup(string currentWallpaper)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(currentWallpaper) || !File.Exists(currentWallpaper)) return;
            if (IsGeneratedWidgetImage(currentWallpaper)) return;
            if (string.Equals(Path.GetFullPath(currentWallpaper), Path.GetFullPath(AppConfig.OriginalWallpaperBackup), StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            string backup = AppConfig.OriginalWallpaperBackup;
            if (!File.Exists(backup))
            {
                File.Copy(currentWallpaper, backup, overwrite: true);
            }
        }
        catch { }
    }

    public static async Task EnsureOriginalLockScreenBackupAsync()
    {
        try
        {
            string backup = AppConfig.OriginalLockscreenBackup;
            if (File.Exists(backup)) return;

            string? dir = Path.GetDirectoryName(backup);
            if (!string.IsNullOrWhiteSpace(dir)) Directory.CreateDirectory(dir);

            using var stream = Windows.System.UserProfile.LockScreen.GetImageStream();
            if (stream == null || stream.Size == 0) return;

            string tmp = backup + ".tmp";
            using (var netStream = stream.AsStreamForRead())
            using (var outFile = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                await netStream.CopyToAsync(outFile).ConfigureAwait(false);
            }
            if (new FileInfo(tmp).Length > 0)
            {
                File.Move(tmp, backup, overwrite: true);
            }
            else if (File.Exists(tmp))
            {
                File.Delete(tmp);
            }
        }
        catch { }
    }

    public static bool IsDesktopShowingWidget()
    {
        try
        {
            var desktop = (IDesktopWallpaper)new CDesktopWallpaper();
            if (IsGeneratedWidgetImage(desktop.GetWallpaper(null))) return true;
        }
        catch { }

        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop");
            var val = key?.GetValue("WallPaper") as string;
            if (IsGeneratedWidgetImage(val)) return true;
        }
        catch { }

        return false;
    }

    public static bool HasGeneratedLockScreenFiles() =>
        File.Exists(AppConfig.LockscreenImagePath) ||
        File.Exists(AppConfig.LockscreenImagePathA) ||
        File.Exists(AppConfig.LockscreenImagePathB);

    public static bool HasGeneratedDesktopFiles() =>
        File.Exists(AppConfig.DesktopImagePath) ||
        File.Exists(AppConfig.DesktopImagePathA) ||
        File.Exists(AppConfig.DesktopImagePathB);

    public static void CleanupGeneratedLockScreenFiles()
    {
        foreach (var p in new[] { AppConfig.LockscreenImagePath, AppConfig.LockscreenImagePathA, AppConfig.LockscreenImagePathB })
        {
            try { if (File.Exists(p)) File.Delete(p); } catch { }
        }
    }

    public static void CleanupGeneratedDesktopFiles()
    {
        foreach (var p in new[] { AppConfig.DesktopImagePath, AppConfig.DesktopImagePathA, AppConfig.DesktopImagePathB })
        {
            try { if (File.Exists(p)) File.Delete(p); } catch { }
        }
    }

    public static async Task SetLockScreenAsync(string imagePath)
    {
        if (!File.Exists(imagePath))
        {
            throw new FileNotFoundException("Lock screen image file does not exist", imagePath);
        }

        var storageFile = await Windows.Storage.StorageFile.GetFileFromPathAsync(Path.GetFullPath(imagePath));
        await Windows.System.UserProfile.LockScreen.SetImageFileAsync(storageFile);
    }

    public static void SetDesktopWallpaper(string imagePath)
    {
        if (!File.Exists(imagePath))
        {
            throw new FileNotFoundException("Desktop wallpaper image file does not exist", imagePath);
        }

        var desktop = (IDesktopWallpaper)new CDesktopWallpaper();
        desktop.SetWallpaper(null, Path.GetFullPath(imagePath));
    }

    public static async Task RestoreLockScreenAsync(string? fallbackWallpaper = null)
    {
        string? candidate = File.Exists(AppConfig.OriginalLockscreenBackup)
            ? AppConfig.OriginalLockscreenBackup
            : File.Exists(AppConfig.OriginalWallpaperBackup)
                ? AppConfig.OriginalWallpaperBackup
                : (!string.IsNullOrWhiteSpace(fallbackWallpaper) && !IsGeneratedWidgetImage(fallbackWallpaper) && File.Exists(fallbackWallpaper))
                    ? fallbackWallpaper
                    : null;

        if (!string.IsNullOrWhiteSpace(candidate))
        {
            await SetLockScreenAsync(candidate).ConfigureAwait(false);
        }
        CleanupGeneratedLockScreenFiles();
    }

    public static void RestoreDesktopWallpaper(string? fallbackWallpaper = null)
    {
        string? candidate = File.Exists(AppConfig.OriginalWallpaperBackup)
            ? AppConfig.OriginalWallpaperBackup
            : (!string.IsNullOrWhiteSpace(fallbackWallpaper) && !IsGeneratedWidgetImage(fallbackWallpaper) && File.Exists(fallbackWallpaper))
                ? fallbackWallpaper
                : null;

        if (!string.IsNullOrWhiteSpace(candidate))
        {
            SetDesktopWallpaper(candidate);
        }
        CleanupGeneratedDesktopFiles();
    }

    public static async Task RestoreOriginalAsync()
    {
        try
        {
            await RestoreLockScreenAsync().ConfigureAwait(false);
        }
        catch { }

        try
        {
            RestoreDesktopWallpaper();
        }
        catch { }
    }
}
