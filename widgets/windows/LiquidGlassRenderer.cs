using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;

namespace BlackboarderWidget;

public static class LiquidGlassRenderer
{
    private const char BulletChar = '\u2022';
    private const char CheckChar = '\u2713';

    private static readonly object WallpaperCacheLock = new();
    private static string? _cachedWallpaperKey;
    private static Bitmap? _cachedWallpaperBitmap;
    private static readonly Dictionary<string, string> ResolvedFontCache = new(StringComparer.OrdinalIgnoreCase);

    private static Bitmap? TryCloneCachedBaseWallpaper(string? wallpaperPath, int screenWidth, int screenHeight)
    {
        if (string.IsNullOrWhiteSpace(wallpaperPath) || !File.Exists(wallpaperPath)) return null;

        try
        {
            long writeTicks = File.GetLastWriteTimeUtc(wallpaperPath).Ticks;
            string cacheKey = $"{wallpaperPath}|{writeTicks}|{screenWidth}x{screenHeight}";

            lock (WallpaperCacheLock)
            {
                if (_cachedWallpaperBitmap != null && string.Equals(_cachedWallpaperKey, cacheKey, StringComparison.Ordinal))
                {
                    return (Bitmap)_cachedWallpaperBitmap.Clone();
                }
            }

            byte[] imgBytes = File.ReadAllBytes(wallpaperPath);
            using var ms = new MemoryStream(imgBytes, writable: false);
            using var baseImg = Image.FromStream(ms, useEmbeddedColorManagement: true, validateImageData: false);

            var scaledBase = new Bitmap(screenWidth, screenHeight, PixelFormat.Format32bppArgb);
            using (var sg = Graphics.FromImage(scaledBase))
            {
                sg.InterpolationMode = InterpolationMode.HighQualityBicubic;
                float scale = Math.Max((float)screenWidth / baseImg.Width, (float)screenHeight / baseImg.Height);
                int drawW = (int)(baseImg.Width * scale);
                int drawH = (int)(baseImg.Height * scale);
                int drawX = (screenWidth - drawW) / 2;
                int drawY = (screenHeight - drawH) / 2;
                sg.DrawImage(baseImg, drawX, drawY, drawW, drawH);
            }

            lock (WallpaperCacheLock)
            {
                _cachedWallpaperBitmap?.Dispose();
                _cachedWallpaperBitmap = scaledBase;
                _cachedWallpaperKey = cacheKey;
                return (Bitmap)_cachedWallpaperBitmap.Clone();
            }
        }
        catch (Exception ex)
        {
            Program.Log($"Base wallpaper load warning ({wallpaperPath}): {ex.GetType().Name}: {ex.Message}");
            return null;
        }
    }

    public static GraphicsPath GetRoundedRectanglePath(RectangleF rect, float radius)
    {
        var path = new GraphicsPath();
        if (radius <= 0.5f)
        {
            path.AddRectangle(rect);
            return path;
        }
        float rad = Math.Min(radius, Math.Min(rect.Width * 0.5f, rect.Height * 0.5f));
        const float exp = 2.0f / 3.4f; // Smooth G2 superellipse squircle matching SquircleSdf
        const int steps = 36;
        var pts = new PointF[(steps + 1) * 4];
        int idx = 0;

        float tlx = rect.Left + rad, tly = rect.Top + rad;
        float trx = rect.Right - rad, tryy = rect.Top + rad;
        float brx = rect.Right - rad, bry = rect.Bottom - rad;
        float blx = rect.Left + rad, bly = rect.Bottom - rad;

        for (int i = 0; i <= steps; i++)
        {
            float a = (i / (float)steps) * (MathF.PI * 0.5f);
            float ex = rad * MathF.Pow(MathF.Cos(a), exp);
            float ey = rad * MathF.Pow(MathF.Sin(a), exp);
            pts[idx++] = new PointF(tlx - ex, tly - ey);
        }
        for (int i = 0; i <= steps; i++)
        {
            float a = (i / (float)steps) * (MathF.PI * 0.5f);
            float ex = rad * MathF.Pow(MathF.Cos(a), exp);
            float ey = rad * MathF.Pow(MathF.Sin(a), exp);
            pts[idx++] = new PointF(trx + ey, tryy - ex);
        }
        for (int i = 0; i <= steps; i++)
        {
            float a = (i / (float)steps) * (MathF.PI * 0.5f);
            float ex = rad * MathF.Pow(MathF.Cos(a), exp);
            float ey = rad * MathF.Pow(MathF.Sin(a), exp);
            pts[idx++] = new PointF(brx + ex, bry + ey);
        }
        for (int i = 0; i <= steps; i++)
        {
            float a = (i / (float)steps) * (MathF.PI * 0.5f);
            float ex = rad * MathF.Pow(MathF.Cos(a), exp);
            float ey = rad * MathF.Pow(MathF.Sin(a), exp);
            pts[idx++] = new PointF(blx - ey, bly + ex);
        }

        path.AddPolygon(pts);
        return path;
    }

    private static void FillBox(Graphics g, Brush brush, RectangleF rect, float radius)
    {
        if (radius <= 0.5f)
        {
            g.FillRectangle(brush, rect);
            return;
        }
        using var path = GetRoundedRectanglePath(rect, radius);
        g.FillPath(brush, path);
    }

    private static void DrawBox(Graphics g, Pen pen, RectangleF rect, float radius)
    {
        if (radius <= 0.5f)
        {
            g.DrawRectangle(pen, rect.X, rect.Y, rect.Width, rect.Height);
            return;
        }
        using var path = GetRoundedRectanglePath(rect, radius);
        g.DrawPath(pen, path);
    }

    public static void DrawColorTag(Graphics g, Brush brush, float x, float y, float size = 9f, float radius = 0f)
    {
        var tagRect = new RectangleF(x, y, size, size);
        FillBox(g, brush, tagRect, radius);
    }

    public static string GetPendingSummary(List<TaskItem> tasks)
    {
        var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var t in tasks)
        {
            if (t.IsCompleted() || string.Equals(t.Status, "dismissed", StringComparison.OrdinalIgnoreCase)) continue;
            string raw = !string.IsNullOrWhiteSpace(t.Type) ? t.Type.ToLowerInvariant().Trim() : "assignment";
            string type = (raw == "hw") ? "assignment" : raw;
            counts[type] = counts.TryGetValue(type, out int val) ? val + 1 : 1;
        }

        var parts = new List<string>();
        if (counts.TryGetValue("quiz", out int q) && q > 0)
            parts.Add($"{q} Quiz{(q > 1 ? "zes" : "")}");
        if (counts.TryGetValue("exam", out int e) && e > 0)
            parts.Add($"{e} Exam{(e > 1 ? "s" : "")}");
        if (counts.TryGetValue("assignment", out int a) && a > 0)
            parts.Add($"{a} HW");
        if (counts.TryGetValue("lab", out int l) && l > 0)
            parts.Add($"{l} Lab{(l > 1 ? "s" : "")}");
        if (counts.TryGetValue("project", out int p) && p > 0)
            parts.Add($"{p} Proj{(p > 1 ? "s" : "")}");
        if (counts.TryGetValue("other", out int o) && o > 0)
            parts.Add($"{o} Other");

        return string.Join($" {BulletChar} ", parts);
    }

    private static void DrawCrispString(Graphics g, string text, Font font, Brush foreground, Brush shadow, float x, float y)
    {
        g.DrawString(text, font, shadow, x + 0.5f, y + 0.85f);
        g.DrawString(text, font, foreground, x, y);
    }

    private static void DrawCrispString(Graphics g, string text, Font font, Brush foreground, Brush shadow, RectangleF rect, StringFormat format)
    {
        var shadowRect = new RectangleF(rect.X + 0.5f, rect.Y + 0.85f, rect.Width, rect.Height);
        g.DrawString(text, font, shadow, shadowRect, format);
        g.DrawString(text, font, foreground, rect, format);
    }

    private static Color ParseColor(string? hex, Color fallback)
    {
        if (string.IsNullOrWhiteSpace(hex)) return fallback;
        try
        {
            return ColorTranslator.FromHtml(hex.Trim());
        }
        catch
        {
            return fallback;
        }
    }

    private static int AlphaFromOpacity(double? opacity, int fallbackAlpha)
    {
        if (!opacity.HasValue || double.IsNaN(opacity.Value)) return fallbackAlpha;
        return Math.Clamp((int)Math.Round(opacity.Value * 255.0), 0, 255);
    }

    private static float SquircleSdf(float px, float py, float w, float h, float r)
    {
        float halfW = w * 0.5f;
        float halfH = h * 0.5f;
        if (r <= 0.5f)
        {
            float qx = Math.Abs(px - halfW) - halfW;
            float qy = Math.Abs(py - halfH) - halfH;
            return MathF.Sqrt(Math.Max(qx, 0f) * Math.Max(qx, 0f) + Math.Max(qy, 0f) * Math.Max(qy, 0f)) + Math.Min(Math.Max(qx, qy), 0f);
        }

        // G2 continuous superellipse squircle distance (smooth curvature transition matching iOS / Liquid Glass)
        float rad = Math.Min(r, Math.Min(halfW, halfH));
        float dx = Math.Abs(px - halfW) - (halfW - rad);
        float dy = Math.Abs(py - halfH) - (halfH - rad);
        if (dx > 0f && dy > 0f)
        {
            const float p = 3.4f;
            float norm = MathF.Pow(MathF.Pow(dx / rad, p) + MathF.Pow(dy / rad, p), 1f / p);
            return (norm - 1f) * rad;
        }
        return Math.Max(dx, dy) - rad;
    }

    private static unsafe void SampleBilinear(byte* basePtr, int stride, int w, int h, float fx, float fy, out float b, out float gCh, out float r)
    {
        fx = Math.Clamp(fx, 0f, w - 1.001f);
        fy = Math.Clamp(fy, 0f, h - 1.001f);
        int x0 = (int)fx;
        int y0 = (int)fy;
        int x1 = Math.Min(x0 + 1, w - 1);
        int y1 = Math.Min(y0 + 1, h - 1);
        float tx = fx - x0;
        float ty = fy - y0;
        float itx = 1f - tx;
        float ity = 1f - ty;

        byte* p00 = basePtr + (y0 * stride) + (x0 * 4);
        byte* p10 = basePtr + (y0 * stride) + (x1 * 4);
        byte* p01 = basePtr + (y1 * stride) + (x0 * 4);
        byte* p11 = basePtr + (y1 * stride) + (x1 * 4);

        float w00 = itx * ity;
        float w10 = tx * ity;
        float w01 = itx * ty;
        float w11 = tx * ty;

        b = p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11;
        gCh = p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11;
        r = p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11;
    }

    private static unsafe void ApplyLiquidGlassOptics(
        Bitmap blurred,
        Bitmap crispSource,
        float cornerRadius,
        float transparency,
        Color bgTopBase,
        Color bgMidBase,
        int washTopAlpha,
        int washBottomAlpha,
        int specTopAlpha,
        int specBotAlpha)
    {
        int w = blurred.Width;
        int h = blurred.Height;
        if (w < 8 || h < 8) return;

        using var frostedCopy = (Bitmap)blurred.Clone();
        var rect = new Rectangle(0, 0, w, h);
        BitmapData dstData = blurred.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        BitmapData frostData = frostedCopy.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        BitmapData sharpData = crispSource.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);

        try
        {
            byte* dstBase = (byte*)dstData.Scan0;
            byte* frostBase = (byte*)frostData.Scan0;
            byte* sharpBase = (byte*)sharpData.Scan0;
            int stride = dstData.Stride;
            int frostStride = frostData.Stride;
            int sharpStride = sharpData.Stride;

            float cx = w * 0.5f;
            float cy = h * 0.5f;
            float rimWidth = cornerRadius > 0.5f ? Math.Clamp(Math.Min(w, h) * 0.065f, 10f, 14f) : 10f;
            float pullScale = 0.036f * (0.65f + 0.35f * transparency);
            float satBoost = 1.42f; // Vibrant liquid glass backdrop magnification (onemorethink/docs/card.md)

            System.Threading.Tasks.Parallel.For(0, h, y =>
            {
                byte* dstRow = dstBase + (y * stride);
                float vy = y / Math.Max(1f, h - 1f);
                float washAlpha = (washTopAlpha * (1f - vy) + washBottomAlpha * vy) / 255f;
                float washR = bgTopBase.R * (1f - vy) + bgMidBase.R * vy;
                float washG = bgTopBase.G * (1f - vy) + bgMidBase.G * vy;
                float washB = bgTopBase.B * (1f - vy) + bgMidBase.B * vy;
                float specAlpha = (specTopAlpha * (1f - vy) + specBotAlpha * vy) / 255f;

                for (int x = 0; x < w; x++)
                {
                    float sdf = SquircleSdf(x + 0.5f, y + 0.5f, w, h, cornerRadius);
                    float edgeCov = Math.Clamp(0.5f - sdf, 0f, 1f);
                    if (edgeCov <= 0.002f)
                    {
                        int emptyOff = x * 4;
                        dstRow[emptyOff] = 0;
                        dstRow[emptyOff + 1] = 0;
                        dstRow[emptyOff + 2] = 0;
                        dstRow[emptyOff + 3] = 0;
                        continue;
                    }

                    float distInside = Math.Max(0f, -sdf);
                    float fx = x;
                    float fy = y;
                    float sharpMix = 0f;
                    float dispShift = 0f;

                    if (distInside < rimWidth)
                    {
                        float rimT = 1f - (distInside / rimWidth);
                        float bend = rimT * rimT * (0.4f + 0.6f * rimT);
                        float dx = cx - x;
                        float dy = cy - y;
                        fx = x + dx * pullScale * bend;
                        fy = y + dy * pullScale * bend;
                        sharpMix = Math.Clamp(bend * 0.42f, 0f, 0.42f);
                        dispShift = cornerRadius > 0.5f ? bend * 0.65f : 0f;
                    }

                    float dirLen = MathF.Sqrt((cx - x) * (cx - x) + (cy - y) * (cy - y)) + 0.001f;
                    float ux = (cx - x) / dirLen;
                    float uy = (cy - y) / dirLen;

                    SampleBilinear(frostBase, frostStride, w, h, fx, fy, out float fb, out float fg, out float fr);
                    float sb, sg, sr;
                    if (dispShift > 0.05f)
                    {
                        SampleBilinear(sharpBase, sharpStride, w, h, fx + ux * dispShift, fy + uy * dispShift, out _, out _, out sr);
                        SampleBilinear(sharpBase, sharpStride, w, h, fx, fy, out _, out sg, out _);
                        SampleBilinear(sharpBase, sharpStride, w, h, fx - ux * dispShift, fy - uy * dispShift, out sb, out _, out _);
                    }
                    else
                    {
                        SampleBilinear(sharpBase, sharpStride, w, h, fx, fy, out sb, out sg, out sr);
                    }

                    float b = fb * (1f - sharpMix) + sb * sharpMix;
                    float gCh = fg * (1f - sharpMix) + sg * sharpMix;
                    float r = fr * (1f - sharpMix) + sr * sharpMix;

                    // Saturation boost (1.45x) around Rec.709 luminance
                    float luma = 0.2126f * r + 0.7152f * gCh + 0.0722f * b;
                    b = Math.Clamp(luma + (b - luma) * satBoost, 0f, 255f);
                    gCh = Math.Clamp(luma + (gCh - luma) * satBoost, 0f, 255f);
                    r = Math.Clamp(luma + (r - luma) * satBoost, 0f, 255f);

                    // Obsidian tint + vertical specular sheen in floating-point precision
                    b = b * (1f - washAlpha) + washB * washAlpha;
                    gCh = gCh * (1f - washAlpha) + washG * washAlpha;
                    r = r * (1f - washAlpha) + washR * washAlpha;

                    b = b * (1f - specAlpha) + 246f * specAlpha;
                    gCh = gCh * (1f - specAlpha) + 244f * specAlpha;
                    r = r * (1f - specAlpha) + 244f * specAlpha;

                    // Analytic SDF specular bevel rim + subtle inner caustic + micro-dither (eliminates polygon/GDI+ double-edge)
                    if (distInside < 3.0f)
                    {
                        float diagT = Math.Clamp(0.5f * (1f - x / Math.Max(1f, w - 1f)) + 0.5f * (1f - y / Math.Max(1f, h - 1f)), 0f, 1f);
                        float caustic = (1f - distInside / 3.0f) * (10f + 16f * transparency);
                        float rimAlpha = distInside <= 1.25f
                            ? (1f - distInside / 1.25f) * ((0.16f + 0.14f * transparency) + (0.28f + 0.22f * transparency) * diagT)
                            : 0f;
                        b = b * (1f - rimAlpha) + 246f * rimAlpha + caustic;
                        gCh = gCh * (1f - rimAlpha) + 244f * rimAlpha + caustic;
                        r = r * (1f - rimAlpha) + 244f * rimAlpha + caustic;
                    }

                    uint hVal = (uint)((x * 374761393) ^ (y * 668265263));
                    hVal = (hVal ^ (hVal >> 13)) * 1274126177u;
                    float dither = (((hVal >> 24) & 255) / 255f - 0.5f) * 1.15f;

                    int off = x * 4;
                    dstRow[off] = (byte)Math.Clamp(b + dither, 0f, 255f);
                    dstRow[off + 1] = (byte)Math.Clamp(gCh + dither, 0f, 255f);
                    dstRow[off + 2] = (byte)Math.Clamp(r + dither, 0f, 255f);
                    dstRow[off + 3] = (byte)Math.Clamp(MathF.Round(edgeCov * 255f), 0f, 255f);
                }
            });
        }
        finally
        {
            blurred.UnlockBits(dstData);
            frostedCopy.UnlockBits(frostData);
            crispSource.UnlockBits(sharpData);
        }
    }

    public static Bitmap RenderWidget(
        string? wallpaperPath,
        List<TaskItem> tasks,
        List<CourseItem>? courses,
        AppConfig config,
        int screenWidth,
        int screenHeight,
        bool isOffline = false,
        StudentProfile? profile = null,
        WidgetStyleConfig? styleConfig = null,
        bool includeHidden = false,
        bool includeClasses = true)
    {
        screenWidth = Math.Max(480, screenWidth);
        screenHeight = Math.Max(320, screenHeight);
        var theme = styleConfig?.Theme;

        // 1. Clone pre-scaled base wallpaper image from memory cache (or decode once on first render / wallpaper change)
        Bitmap? bmp = TryCloneCachedBaseWallpaper(wallpaperPath, screenWidth, screenHeight);
        bool baseDrawn = bmp != null;
        bmp ??= new Bitmap(screenWidth, screenHeight, PixelFormat.Format32bppArgb);

        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;

        if (!baseDrawn)
        {
            g.Clear(ParseColor(theme?.BgMid, Color.Black)); // Pure neutral black matching mobile widget
        }

        // 2. Prepare tasks for display (exclude completed/done/submitted/graded tasks; skip rule-hidden unless toggled on)
        var activePending = new List<TaskItem>();
        var nowUtc = DateTime.UtcNow;
        foreach (var t in tasks)
        {
            if (string.Equals(t.Status, "dismissed", StringComparison.OrdinalIgnoreCase)) continue;
            if (!includeHidden && t.IsHidden()) continue;
            if (t.IsCompleted()) continue;
            var dueUtc = t.GetDueDateTimeUtc();
            if (dueUtc.HasValue && dueUtc.Value < nowUtc.AddHours(-1)) continue;
            activePending.Add(t);
        }

        activePending.Sort((x, y) =>
        {
            var dx = x.GetDueDateTimeUtc() ?? DateTime.MaxValue;
            var dy = y.GetDueDateTimeUtc() ?? DateTime.MaxValue;
            return dx.CompareTo(dy);
        });

        int limit = Math.Clamp(config.MaxTasks, 1, 9);
        var nowLocal = DateTime.Now;
        var todayClasses = includeClasses ? CourseItem.GetTodayUpcomingClasses(courses, nowLocal) : new List<TodayClassOccurrence>();
        int classCap = activePending.Count == 0 ? limit : (limit >= 3 ? 1 : 0);
        var shownClasses = todayClasses.Count > classCap ? todayClasses.GetRange(0, classCap) : todayClasses;
        int taskCap = Math.Max(0, limit - shownClasses.Count);
        var displayTasks = activePending.Count > taskCap ? activePending.GetRange(0, taskCap) : activePending;
        int totalRows = shownClasses.Count + displayTasks.Count;

        string caughtUpLabel = !string.IsNullOrWhiteSpace(styleConfig?.CaughtUpSummary)
            ? styleConfig.CaughtUpSummary
            : "All Caught Up";
        string summaryText = GetPendingSummary(activePending);
        if (string.IsNullOrWhiteSpace(summaryText))
        {
            summaryText = (activePending.Count == 0 && shownClasses.Count > 0)
                ? $"{shownClasses.Count} Class{(shownClasses.Count > 1 ? "es" : "")} Today"
                : caughtUpLabel;
        }

        // 3. Concentric Liquid Glass geometry ("Square" 0px Swiss Grid OR G2 "Squircle" Liquid Glass)
        float scaleW = screenWidth / 1920f;
        float scaleH = screenHeight / 1080f;

        bool isSquare = string.Equals(config.Shape, "Square", StringComparison.OrdinalIgnoreCase);
        int widgetW = Math.Max(460, (int)(540 * scaleW));
        float widgetRadius = isSquare ? 0f : 28f;
        int padding = Math.Clamp(theme?.Padding ?? (isSquare ? 18 : 16), 10, 32);
        int margin = Math.Max(16, (int)(45 * scaleH));
        int headerH = Math.Clamp(theme?.HeaderHeight ?? (isSquare ? 34 : 36), 24, 52);
        int headerGap = Math.Clamp(theme?.HeaderGap ?? 10, 4, 20);
        int rowH = Math.Clamp(theme?.RowHeight ?? 54, 40, 76);
        int rowGap = Math.Clamp(theme?.RowGap ?? 6, 2, 16);
        int emptyH = isSquare ? 52 : 56;
        int contentH = totalRows > 0
            ? (totalRows * rowH) + ((totalRows - 1) * rowGap)
            : emptyH;
        int widgetH = padding + headerH + headerGap + contentH + padding;

        int widgetX = config.Position switch
        {
            "TopLeft" => margin,
            "BottomLeft" => margin,
            "TopRight" => screenWidth - widgetW - margin,
            "BottomRight" => screenWidth - widgetW - margin,
            _ => (screenWidth - widgetW) / 2 // BottomCenter & TopCenter
        };

        int widgetY = config.Position switch
        {
            "TopCenter" => (int)(560 * scaleH),
            "TopLeft" => margin,
            "TopRight" => margin,
            _ => screenHeight - widgetH - margin // BottomCenter, BottomRight, BottomLeft
        };

        widgetX = Math.Clamp(widgetX, 0, Math.Max(0, screenWidth - widgetW));
        widgetY = Math.Clamp(widgetY, 0, Math.Max(0, screenHeight - widgetH));

        var widgetRect = new RectangleF(widgetX, widgetY, widgetW, widgetH);

        // 4. Liquid Glass: Sample crisp wallpaper BEFORE painting outer ambient shadow (keeps edge refraction pure)
        int cropX = Math.Max(0, (int)widgetRect.X);
        int cropY = Math.Max(0, (int)widgetRect.Y);
        int cropW = Math.Min(bmp.Width - cropX, (int)widgetRect.Width);
        int cropH = Math.Min(bmp.Height - cropY, (int)widgetRect.Height);

        using (var excludePath = GetRoundedRectanglePath(widgetRect, widgetRadius))
        {
            var shadowClip = g.Save();
            g.SetClip(excludePath, CombineMode.Exclude);
            for (int i = 4; i >= 1; i--)
            {
                int shadowAlpha = (int)(11 / (float)i);
                var shadowRect = new RectangleF(
                    widgetRect.X - i * 1.0f,
                    widgetRect.Y + i * 1.4f,
                    widgetRect.Width + i * 2.0f,
                    widgetRect.Height + i * 1.6f
                );
                using var shadowBrush = new SolidBrush(Color.FromArgb(shadowAlpha, 0, 0, 0));
                FillBox(g, shadowBrush, shadowRect, isSquare ? 0f : widgetRadius + i * 0.8f);
            }
            g.Restore(shadowClip);
        }

        Color borderColorBase = Color.FromArgb(244, 244, 246); // #F4F4F6 Swiss Grid near-white
        Color accentBase = (styleConfig?.Version ?? 0) >= 4
            ? ParseColor(theme?.AccentColor, Color.FromArgb(244, 244, 246))
            : Color.FromArgb(244, 244, 246);
        Color bgTopBase = ParseColor(theme?.BgTop, Color.Black);
        Color bgMidBase = ParseColor(theme?.BgMid, Color.Black);

        float trans = Math.Clamp(config.GlassTransparency, 0, 100) / 100f;
        int washTopAlpha = Math.Clamp((int)Math.Round(220.0 * (1.0 - trans) + 32.0 * trans), 24, 235);
        int washBottomAlpha = Math.Clamp((int)Math.Round(242.0 * (1.0 - trans) + 48.0 * trans), 36, 248);

        if (cropW > 4 && cropH > 4)
        {
            using var sharpCopy = bmp.Clone(new Rectangle(cropX, cropY, cropW, cropH), PixelFormat.Format32bppArgb);
            using var cropped = (Bitmap)sharpCopy.Clone();
            int effectiveBlur = config.BlurRadius >= 1 ? config.BlurRadius : 0;
            if (effectiveBlur >= 1)
            {
                try
                {
                    FastBlurEngine.ApplyGaussian(cropped, effectiveBlur);
                }
                catch (Exception ex)
                {
                    Program.Log($"Blur fallback warning: {ex.GetType().Name}: {ex.Message}");
                }
            }
            int specTopAlpha = Math.Clamp((int)Math.Round(22.0 + 28.0 * trans), 16, 56);
            int specBotAlpha = Math.Clamp((int)Math.Round(4.0 + 10.0 * trans), 4, 20);
            try
            {
                ApplyLiquidGlassOptics(cropped, sharpCopy, widgetRadius, trans, bgTopBase, bgMidBase, washTopAlpha, washBottomAlpha, specTopAlpha, specBotAlpha);
            }
            catch (Exception ex)
            {
                Program.Log($"Glass optics warning: {ex.GetType().Name}: {ex.Message}");
            }

            var state = g.Save();
            g.SmoothingMode = SmoothingMode.HighQuality;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighQuality;
            g.CompositingMode = CompositingMode.SourceOver;
            // Draw pre-masked sub-pixel anti-aliased Liquid Glass bitmap directly (with integrated SDF rim on Squircle)
            g.DrawImageUnscaled(cropped, cropX, cropY);

            if (isSquare)
            {
                using var rimBrush = new LinearGradientBrush(
                    widgetRect,
                    Color.FromArgb(Math.Clamp((int)Math.Round(82 + 62 * trans), 72, 160), borderColorBase),
                    Color.FromArgb(Math.Clamp((int)Math.Round(34 + 32 * trans), 30, 78), borderColorBase),
                    LinearGradientMode.ForwardDiagonal);
                using var borderPen = new Pen(rimBrush, 1.25f);
                DrawBox(g, borderPen, widgetRect, 0f);
            }

            g.Restore(state);
        }

        // 6. Typography Fonts & Brushes (Swiss Grid Two-Tone)
        string fontFamily = ResolvePreferredFont("Inter", "Segoe UI");
        string displayFontFamily = ResolvePreferredFont("Inter Tight", fontFamily);
        using var fontHeader = new Font(displayFontFamily, 9.5f, FontStyle.Bold);
        using var fontSummary = new Font(fontFamily, 8.25f, FontStyle.Bold);
        using var fontTaskTitle = new Font(displayFontFamily, 10.5f, FontStyle.Bold);
        using var fontCourseSub = new Font(fontFamily, 8.5f, FontStyle.Regular);
        using var fontDate = new Font(fontFamily, 9.5f, FontStyle.Bold);
        using var fontTime = new Font(fontFamily, 8.5f, FontStyle.Regular);

        int surfaceDarkAlpha = Math.Clamp((int)Math.Round(48.0 * (1.0 - trans) + 20.0 * trans), 18, 64);
        int surfaceRimAlpha = Math.Clamp((int)Math.Round(28.0 + 20.0 * trans), 26, 54);
        using var headerBgBrush = new SolidBrush(Color.FromArgb(surfaceDarkAlpha + 6, 0, 0, 0));
        using var headerBorderPen = new Pen(Color.FromArgb(surfaceRimAlpha + 4, borderColorBase), 1f);
        using var rowBgBrush = new SolidBrush(Color.FromArgb(surfaceDarkAlpha, 0, 0, 0));
        using var rowBorderPen = new Pen(Color.FromArgb(surfaceRimAlpha, borderColorBase), 1f);
        using var pillBgBrush = new SolidBrush(Color.FromArgb(AlphaFromOpacity(theme?.PillBgOpacity, 36), accentBase));
        using var pillBorderPen = new Pen(Color.FromArgb(AlphaFromOpacity(theme?.PillBorderOpacity, 82), accentBase), 1f);

        using var textHeaderBrush = new SolidBrush(Color.FromArgb(228, 228, 236));
        using var textPrimaryBrush = new SolidBrush(Color.FromArgb(244, 244, 246));  // #F4F4F6
        using var textSecondaryBrush = new SolidBrush(Color.FromArgb(216, 216, 224));
        using var textDateBrush = new SolidBrush(Color.FromArgb(244, 244, 246));     // #F4F4F6
        using var textShadowBrush = new SolidBrush(Color.FromArgb(95, 0, 0, 0));
        using var accentBrush = new SolidBrush(accentBase);

        // 7. Render Concentric Liquid Glass Header Strip Container (or Square 0px)
        float innerX = widgetX + padding;
        float innerW = widgetW - (padding * 2);
        float curY = widgetY + padding;
        float headerRadius = isSquare ? 0f : 12f;
        float rowRadius = isSquare ? 0f : 12f;
        float pillRadius = isSquare ? 0f : 7f;
        float barRadius = isSquare ? 0f : 2f;

        var headerRect = new RectangleF(innerX, curY, innerW, headerH);
        FillBox(g, headerBgBrush, headerRect, headerRadius);
        DrawBox(g, headerBorderPen, headerRect, headerRadius);

        string brandName = !string.IsNullOrWhiteSpace(styleConfig?.BrandName) ? styleConfig.BrandName : "Courseboarder";
        string offlineLabel = !string.IsNullOrWhiteSpace(styleConfig?.OfflineLabel) ? styleConfig.OfflineLabel : "Offline";
        bool showStudentId = styleConfig?.ShowStudentId ?? true;
        string studentId = showStudentId && profile != null
            ? (!string.IsNullOrWhiteSpace(profile.StudentId) ? profile.StudentId : profile.Id)
            : string.Empty;
        string headerTitle = !string.IsNullOrWhiteSpace(studentId)
            ? $"{brandName.ToUpperInvariant()} {BulletChar} {studentId}"
            : (isOffline ? $"{brandName.ToUpperInvariant()} ({offlineLabel.ToUpperInvariant()})" : brandName.ToUpperInvariant());

        var headerTextSize = g.MeasureString(headerTitle, fontHeader);
        DrawCrispString(g, headerTitle, fontHeader, textHeaderBrush, textShadowBrush, innerX + 10f, curY + (headerH - headerTextSize.Height) / 2f);

        // Two-Tone Summary Badge inside Header Right (0px square)
        var summarySize = g.MeasureString(summaryText, fontSummary);
        float pillW = summarySize.Width + 14f;
        float pillH = 22f;
        float pillX = innerX + innerW - pillW - 7f;
        float pillY = curY + (headerH - pillH) / 2f;
        var pillRect = new RectangleF(pillX, pillY, pillW, pillH);
        FillBox(g, pillBgBrush, pillRect, pillRadius);
        DrawBox(g, pillBorderPen, pillRect, pillRadius);
        DrawCrispString(g, summaryText, fontSummary, accentBrush, textShadowBrush, pillX + 7f, pillY + (pillH - summarySize.Height) / 2f);

        curY += headerH + headerGap;

        // 8. Render Today's Classes + Deadline Rows with Vertical Course Color Accent Bar
        if (totalRows == 0)
        {
            var emptyRect = new RectangleF(innerX, curY, innerW, emptyH);
            FillBox(g, headerBgBrush, emptyRect, rowRadius);
            DrawBox(g, headerBorderPen, emptyRect, rowRadius);
            string emptyText = isOffline
                ? (!string.IsNullOrWhiteSpace(styleConfig?.EmptyOfflineText) ? styleConfig.EmptyOfflineText : $"Offline {BulletChar} No cached deadlines")
                : (!string.IsNullOrWhiteSpace(styleConfig?.EmptyText) ? styleConfig.EmptyText : "All caught up! No pending deadlines");
            var emptySize = g.MeasureString(emptyText, fontCourseSub);
            DrawCrispString(g, emptyText, fontCourseSub, textSecondaryBrush, textShadowBrush, innerX + (innerW - emptySize.Width) / 2f, curY + (emptyH - emptySize.Height) / 2f);
        }
        else
        {
            using var strFormat = new StringFormat
            {
                Trimming = StringTrimming.EllipsisCharacter,
                FormatFlags = StringFormatFlags.NoWrap
            };

            foreach (var cls in shownClasses)
            {
                var rowRect = new RectangleF(innerX, curY, innerW, rowH);
                FillBox(g, rowBgBrush, rowRect, rowRadius);
                DrawBox(g, rowBorderPen, rowRect, rowRadius);

                string courseColorHex = new TaskItem
                {
                    CourseColor = cls.ColorHex,
                    CourseCode = cls.CourseCode,
                    CourseName = cls.CourseName,
                    Title = cls.Title
                }.ResolveColor(courses);

                Color courseColor;
                try { courseColor = ColorTranslator.FromHtml(courseColorHex); }
                catch { courseColor = Color.FromArgb(113, 113, 122); }

                float barX = innerX + 10f;
                float barH = 30f;
                float barY = curY + (rowH - barH) / 2f;
                var barRect = new RectangleF(barX, barY, 4f, barH);
                using (var barBrush = new SolidBrush(courseColor))
                {
                    FillBox(g, barBrush, barRect, barRadius);
                }

                string clsSubText = !string.IsNullOrWhiteSpace(cls.Room)
                    ? $"Class {BulletChar} {cls.Room}"
                    : "Class Today";
                var dateSize = g.MeasureString(cls.StatusTag, fontDate);
                float rightPad = innerX + innerW - 10f;
                float dateX = rightPad - dateSize.Width;

                float textLeft = barX + 12f;
                float topY = curY + 8f;
                float subY = curY + 29f;

                float maxTitleW = Math.Max(100f, dateX - textLeft - 10f);
                var titleRect = new RectangleF(textLeft, topY, maxTitleW, 20f);

                float timeW = g.MeasureString(cls.TimeLabel, fontTime).Width;
                float rightColW = Math.Max(dateSize.Width, timeW);
                float maxCourseW = Math.Max(100f, (rightPad - rightColW) - textLeft - 10f);
                var courseRect = new RectangleF(textLeft, subY, maxCourseW, 18f);

                DrawCrispString(g, cls.Title, fontTaskTitle, textPrimaryBrush, textShadowBrush, titleRect, strFormat);
                DrawCrispString(g, cls.StatusTag, fontDate, textDateBrush, textShadowBrush, dateX, topY);
                DrawCrispString(g, clsSubText, fontCourseSub, textSecondaryBrush, textShadowBrush, courseRect, strFormat);
                DrawCrispString(g, cls.TimeLabel, fontTime, textSecondaryBrush, textShadowBrush, rightPad - timeW, subY);

                curY += rowH + rowGap;
            }

            foreach (var t in displayTasks)
            {
                var rowRect = new RectangleF(innerX, curY, innerW, rowH);
                FillBox(g, rowBgBrush, rowRect, rowRadius);
                DrawBox(g, rowBorderPen, rowRect, rowRadius);

                string courseColorHex = t.ResolveColor(courses);
                string courseName = t.GetCleanCourseName();
                string dayStr = t.GetFormattedDate();
                string timeStr = t.GetFormattedTime();
                string locStr = config.ShowLocation ? t.GetCleanLocation() : string.Empty;

                string courseSubText = !string.IsNullOrWhiteSpace(locStr)
                    ? $"{courseName}  {BulletChar}  {locStr}"
                    : courseName;

                Color courseColor;
                try
                {
                    courseColor = ColorTranslator.FromHtml(courseColorHex);
                }
                catch
                {
                    courseColor = Color.FromArgb(113, 113, 122); // #71717A neutral fallback
                }

                // Vertical course color accent bar on the left edge inside the row
                float barX = innerX + 10f;
                float barH = 30f;
                float barY = curY + (rowH - barH) / 2f;
                var barRect = new RectangleF(barX, barY, 4f, barH);
                using (var barBrush = new SolidBrush(courseColor))
                {
                    FillBox(g, barBrush, barRect, barRadius);
                }

                var dateSize = g.MeasureString(dayStr, fontDate);
                float rightPad = innerX + innerW - 10f;
                float dateX = rightPad - dateSize.Width;

                float textLeft = barX + 12f;
                float topY = curY + 8f;
                float subY = curY + 29f;

                float maxTitleW = Math.Max(100f, dateX - textLeft - 10f);
                var titleRect = new RectangleF(textLeft, topY, maxTitleW, 20f);

                float rightColW = dateSize.Width;
                float timeW = !string.IsNullOrWhiteSpace(timeStr) ? g.MeasureString(timeStr, fontTime).Width : 0f;
                rightColW = Math.Max(rightColW, timeW);
                float maxCourseW = Math.Max(100f, (rightPad - rightColW) - textLeft - 10f);
                var courseRect = new RectangleF(textLeft, subY, maxCourseW, 18f);

                DrawCrispString(g, t.Title, fontTaskTitle, textPrimaryBrush, textShadowBrush, titleRect, strFormat);
                DrawCrispString(g, dayStr, fontDate, textDateBrush, textShadowBrush, dateX, topY);
                DrawCrispString(g, courseSubText, fontCourseSub, textSecondaryBrush, textShadowBrush, courseRect, strFormat);

                if (!string.IsNullOrWhiteSpace(timeStr))
                {
                    DrawCrispString(g, timeStr, fontTime, textSecondaryBrush, textShadowBrush, rightPad - timeW, subY);
                }

                curY += rowH + rowGap;
            }
        }

        return bmp;
    }

    internal static string ResolvePreferredFont(string primary, string fallback)
    {
        string cacheKey = $"{primary}||{fallback}";
        lock (ResolvedFontCache)
        {
            if (ResolvedFontCache.TryGetValue(cacheKey, out var cached))
            {
                return cached;
            }
        }

        string resolved = fallback;
        try
        {
            using var installed = new InstalledFontCollection();
            foreach (var fam in installed.Families)
            {
                if (string.Equals(fam.Name, primary, StringComparison.OrdinalIgnoreCase) &&
                    fam.IsStyleAvailable(FontStyle.Regular) &&
                    fam.IsStyleAvailable(FontStyle.Bold))
                {
                    resolved = fam.Name;
                    break;
                }
            }
        }
        catch { }

        lock (ResolvedFontCache)
        {
            ResolvedFontCache[cacheKey] = resolved;
        }
        return resolved;
    }
}
