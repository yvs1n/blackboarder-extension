using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace BlackboarderWidget;

public class TaskItem
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("title")]
    public string Title { get; set; } = string.Empty;

    [JsonPropertyName("courseCode")]
    public string CourseCode { get; set; } = string.Empty;

    [JsonPropertyName("courseName")]
    public string CourseName { get; set; } = string.Empty;

    [JsonPropertyName("courseColor")]
    public string CourseColor { get; set; } = string.Empty;

    [JsonPropertyName("dueDate")]
    public string DueDate { get; set; } = string.Empty;

    [JsonPropertyName("hasSpecificTime")]
    public bool? HasSpecificTime { get; set; }

    [JsonPropertyName("room")]
    public string Room { get; set; } = string.Empty;

    [JsonPropertyName("type")]
    public string Type { get; set; } = string.Empty;

    [JsonPropertyName("status")]
    public string Status { get; set; } = string.Empty;

    [JsonPropertyName("submissionStatus")]
    public string SubmissionStatus { get; set; } = string.Empty;

    [JsonPropertyName("score")]
    public double? Score { get; set; }

    [JsonPropertyName("isDone")]
    public bool IsDone { get; set; }

    [JsonPropertyName("completedAt")]
    public string CompletedAt { get; set; } = string.Empty;

    [JsonPropertyName("visibility")]
    public string Visibility { get; set; } = string.Empty;

    public bool IsHidden() => string.Equals(Visibility, "hidden", StringComparison.OrdinalIgnoreCase);

    public bool IsCompleted()
    {
        if (IsDone) return true;
        if (!string.IsNullOrWhiteSpace(CompletedAt)) return true;
        if (string.Equals(Status, "completed", StringComparison.OrdinalIgnoreCase)) return true;
        if (string.Equals(Status, "done", StringComparison.OrdinalIgnoreCase)) return true;
        if (string.Equals(SubmissionStatus, "submitted", StringComparison.OrdinalIgnoreCase)) return true;
        if (string.Equals(SubmissionStatus, "graded", StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    public DateTime? GetDueDateTimeUtc()
    {
        if (string.IsNullOrWhiteSpace(DueDate)) return null;
        if (DateTime.TryParse(DueDate, out var dt))
        {
            return dt.ToUniversalTime();
        }
        return null;
    }

    public string GetFormattedDate()
    {
        if (string.IsNullOrWhiteSpace(DueDate)) return "TBD";
        if (DateTime.TryParse(DueDate, out var dt))
        {
            var local = dt.ToLocalTime();
            var today = DateTime.Today;
            if (local.Date == today) return "Today";
            if (local.Date == today.AddDays(1)) return "Tomorrow";
            return local.ToString("ddd, MMM d");
        }
        return "TBD";
    }

    public string GetFormattedTime()
    {
        if (HasSpecificTime != true || string.IsNullOrWhiteSpace(DueDate)) return string.Empty;
        if (DateTime.TryParse(DueDate, out var dt))
        {
            return dt.ToLocalTime().ToString("h:mm tt");
        }
        return string.Empty;
    }

    public string GetCleanCourseName()
    {
        string raw = !string.IsNullOrWhiteSpace(CourseName) ? CourseName :
                     !string.IsNullOrWhiteSpace(CourseCode) ? CourseCode : "Course";

        raw = Regex.Replace(raw, @"\s*\(\d+[\s\d]*\)", "").Trim();

        if (Regex.IsMatch(raw, @"calculus|calc\b", RegexOptions.IgnoreCase)) return "Calculus 1";
        if (Regex.IsMatch(raw, @"intro.*comp|computer.*eng", RegexOptions.IgnoreCase)) return "Intro to Comp";
        if (Regex.IsMatch(raw, @"phys.*lab", RegexOptions.IgnoreCase)) return "Physics 1 Lab";
        if (Regex.IsMatch(raw, @"phys", RegexOptions.IgnoreCase)) return "Physics 1";
        if (Regex.IsMatch(raw, @"english|eap", RegexOptions.IgnoreCase)) return "English";
        if (Regex.IsMatch(raw, @"islamic", RegexOptions.IgnoreCase)) return "Islamic";

        var parts = raw.Split(new[] { '-', '|' }, StringSplitOptions.RemoveEmptyEntries);
        return parts.Length > 0 ? parts[0].Trim() : raw;
    }

    public string GetCleanLocation()
    {
        string t = (Type ?? "").ToLowerInvariant();
        if (t == "assignment" || t == "hw" || t == "project") return string.Empty;

        string r = (Room ?? "").Trim();
        if (string.IsNullOrWhiteSpace(r)) return string.Empty;

        r = Regex.Replace(r, @"^(?:room|rm)\s+", "", RegexOptions.IgnoreCase);
        var split = Regex.Split(r, @"\s*[\(\[,\-]\s*(?:men|bldg|building|hall)", RegexOptions.IgnoreCase);
        return split.Length > 0 ? split[0].Trim() : r;
    }

    private static readonly (string Pattern, string Hex)[] DefaultColors = new[]
    {
        (@"(?:phys(?:ics)?.*lab|lab.*phys(?:ics)?|1430116|1430117|0401116)", "#4b99d2"),
        (@"(?:phys(?:ics)?|1430115|1430111|0401115)", "#4b99d2"),
        (@"(?:calculus|calc\b|1440133|1440131|0401101|0401201)", "#dc2626"),
        (@"(?:islamic|0104100|0104101)", "#489160"),
        (@"(?:intro.*comp|comp(?:uter)?\s*eng|1502101|0402101|0402102)", "#7c7c7c"),
        (@"(?:english|eap\b|0202112|0202111)", "#525252")
    };

    public string ResolveColor(IEnumerable<CourseItem>? customCourses = null)
    {
        if (!string.IsNullOrWhiteSpace(CourseColor)) return CourseColor;

        string combined = $"{CourseName} {CourseCode} {Title}".ToLowerInvariant();
        string cCode = (CourseCode ?? "").ToLowerInvariant().Trim();
        string cName = (CourseName ?? "").ToLowerInvariant().Trim();

        if (customCourses != null)
        {
            foreach (var c in customCourses)
            {
                if (string.IsNullOrWhiteSpace(c.ColorHex)) continue;
                string targetCode = (c.CourseCode ?? "").ToLowerInvariant().Trim();
                string targetName = (c.CourseName ?? "").ToLowerInvariant().Trim();

                if (!string.IsNullOrEmpty(targetCode) && (cCode == targetCode || combined.Contains(targetCode)))
                    return c.ColorHex;
                if (!string.IsNullOrEmpty(targetName) && (cName == targetName || combined.Contains(targetName)))
                    return c.ColorHex;
            }
        }

        foreach (var rule in DefaultColors)
        {
            if (Regex.IsMatch(combined, rule.Pattern, RegexOptions.IgnoreCase))
            {
                return rule.Hex;
            }
        }

        return "#71717a";
    }
}

public class ScheduleSlotItem
{
    [JsonPropertyName("days")]
    public List<string> Days { get; set; } = new();

    [JsonPropertyName("startTime")]
    public string StartTime { get; set; } = string.Empty;

    [JsonPropertyName("endTime")]
    public string EndTime { get; set; } = string.Empty;

    [JsonPropertyName("room")]
    public string Room { get; set; } = string.Empty;
}

public class TodayClassOccurrence
{
    public string Title { get; set; } = string.Empty;
    public string CourseCode { get; set; } = string.Empty;
    public string CourseName { get; set; } = string.Empty;
    public string ColorHex { get; set; } = string.Empty;
    public string Room { get; set; } = string.Empty;
    public DateTime StartLocal { get; set; }
    public string StatusTag { get; set; } = "Today";
    public string TimeLabel { get; set; } = string.Empty;
}

public class CourseItem
{
    [JsonPropertyName("courseCode")]
    public string CourseCode { get; set; } = string.Empty;

    [JsonPropertyName("courseName")]
    public string CourseName { get; set; } = string.Empty;

    [JsonPropertyName("colorHex")]
    public string ColorHex { get; set; } = string.Empty;

    [JsonPropertyName("scheduleSlots")]
    public List<ScheduleSlotItem>? ScheduleSlots { get; set; }

    private static readonly Dictionary<string, int> DayMap = new(StringComparer.OrdinalIgnoreCase)
    {
        ["sunday"] = 0, ["sun"] = 0,
        ["monday"] = 1, ["mon"] = 1,
        ["tuesday"] = 2, ["tue"] = 2, ["tues"] = 2,
        ["wednesday"] = 3, ["wed"] = 3,
        ["thursday"] = 4, ["thu"] = 4, ["thur"] = 4, ["thurs"] = 4,
        ["friday"] = 5, ["fri"] = 5,
        ["saturday"] = 6, ["sat"] = 6
    };

    private static bool TryParseClock(string? raw, out int hour, out int minute)
    {
        hour = 0;
        minute = 0;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var m = Regex.Match(raw.Trim(), @"^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$", RegexOptions.IgnoreCase);
        if (!m.Success) return false;
        if (!int.TryParse(m.Groups[1].Value, out hour) || !int.TryParse(m.Groups[2].Value, out minute)) return false;
        string ap = m.Groups[3].Value.ToLowerInvariant();
        if (ap == "pm" && hour < 12) hour += 12;
        if (ap == "am" && hour == 12) hour = 0;
        return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
    }

    public static List<TodayClassOccurrence> GetTodayUpcomingClasses(IEnumerable<CourseItem>? courses, DateTime nowLocal)
    {
        var outList = new List<TodayClassOccurrence>();
        if (courses == null) return outList;
        int todayIdx = (int)nowLocal.DayOfWeek;
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var c in courses)
        {
            if (c?.ScheduleSlots == null) continue;
            foreach (var slot in c.ScheduleSlots)
            {
                if (slot?.Days == null || !slot.Days.Any(d => d != null && DayMap.TryGetValue(d.Trim(), out int idx) && idx == todayIdx))
                {
                    continue;
                }
                if (!TryParseClock(slot.StartTime, out int sh, out int sm)) continue;
                var start = new DateTime(nowLocal.Year, nowLocal.Month, nowLocal.Day, sh, sm, 0);
                var end = TryParseClock(slot.EndTime, out int eh, out int em)
                    ? new DateTime(nowLocal.Year, nowLocal.Month, nowLocal.Day, eh, em, 0)
                    : start.AddHours(1);
                if (end <= start) end = start.AddHours(1);
                if (end <= nowLocal) continue;

                string key = $"{c.CourseName}|{c.CourseCode}|{sh}:{sm}";
                if (!seen.Add(key)) continue;

                int minsUntil = (int)Math.Round((start - nowLocal).TotalMinutes);
                string tag = minsUntil <= 0 ? "Now" : (minsUntil <= 60 ? $"In {minsUntil}m" : "Today");
                string room = Regex.Replace((slot.Room ?? string.Empty).Trim(), @"^(?:room|rm)\s+", "", RegexOptions.IgnoreCase);
                string title = new TaskItem { CourseName = c.CourseName ?? string.Empty, CourseCode = c.CourseCode ?? string.Empty }.GetCleanCourseName();

                outList.Add(new TodayClassOccurrence
                {
                    Title = title,
                    CourseCode = c.CourseCode ?? string.Empty,
                    CourseName = c.CourseName ?? string.Empty,
                    ColorHex = c.ColorHex ?? string.Empty,
                    Room = room,
                    StartLocal = start,
                    StatusTag = tag,
                    TimeLabel = start.ToString("h:mm tt")
                });
            }
        }

        outList.Sort((a, b) => a.StartLocal.CompareTo(b.StartLocal));
        return outList;
    }
}

public class TasksApiResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; set; }

    [JsonPropertyName("tasks")]
    public List<TaskItem> Tasks { get; set; } = new();

    [JsonPropertyName("courses")]
    public List<CourseItem> Courses { get; set; } = new();

    [JsonPropertyName("count")]
    public int Count { get; set; }

    [JsonPropertyName("syncKey")]
    public string SyncKey { get; set; } = string.Empty;

    [JsonPropertyName("profile")]
    public StudentProfile? Profile { get; set; }

    [JsonPropertyName("widgetConfig")]
    public WidgetStyleConfig? WidgetConfig { get; set; }

    [JsonPropertyName("preferences")]
    public SharedPreferencesConfig? Preferences { get; set; }
}

public class SharedPreferencesConfig
{
    [JsonPropertyName("showHiddenInWidgets")]
    public bool? ShowHiddenInWidgets { get; set; }

    [JsonPropertyName("showClassesInCalendar")]
    public bool? ShowClassesInCalendar { get; set; }
}

public class StudentProfile
{
    [JsonPropertyName("name")]
    public string Name { get; set; } = string.Empty;

    [JsonPropertyName("university")]
    public string University { get; set; } = string.Empty;

    [JsonPropertyName("studentId")]
    public string StudentId { get; set; } = string.Empty;

    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;
}

public class WidgetStyleConfig
{
    [JsonPropertyName("version")]
    public int Version { get; set; } = 1;

    [JsonPropertyName("brandName")]
    public string BrandName { get; set; } = "Blackboarder";

    [JsonPropertyName("offlineLabel")]
    public string OfflineLabel { get; set; } = "Offline";

    [JsonPropertyName("showStudentId")]
    public bool ShowStudentId { get; set; } = true;

    [JsonPropertyName("emptyText")]
    public string EmptyText { get; set; } = "All caught up! No pending deadlines";

    [JsonPropertyName("emptyOfflineText")]
    public string EmptyOfflineText { get; set; } = "Offline \u2022 No cached deadlines";

    [JsonPropertyName("caughtUpSummary")]
    public string CaughtUpSummary { get; set; } = "All Caught Up";

    [JsonPropertyName("theme")]
    public WidgetThemeConfig? Theme { get; set; }
}

public class WidgetThemeConfig
{
    [JsonPropertyName("bgTop")]
    public string? BgTop { get; set; }

    [JsonPropertyName("bgMid")]
    public string? BgMid { get; set; }

    [JsonPropertyName("bgBottom")]
    public string? BgBottom { get; set; }

    [JsonPropertyName("glassTopOpacity")]
    public double? GlassTopOpacity { get; set; }

    [JsonPropertyName("glassBottomOpacity")]
    public double? GlassBottomOpacity { get; set; }

    [JsonPropertyName("specularTopOpacity")]
    public double? SpecularTopOpacity { get; set; }

    [JsonPropertyName("specularBottomOpacity")]
    public double? SpecularBottomOpacity { get; set; }

    [JsonPropertyName("borderColor")]
    public string? BorderColor { get; set; }

    [JsonPropertyName("borderOpacity")]
    public double? BorderOpacity { get; set; }

    [JsonPropertyName("headerBgOpacity")]
    public double? HeaderBgOpacity { get; set; }

    [JsonPropertyName("headerBorderOpacity")]
    public double? HeaderBorderOpacity { get; set; }

    [JsonPropertyName("rowBgOpacity")]
    public double? RowBgOpacity { get; set; }

    [JsonPropertyName("rowBorderOpacity")]
    public double? RowBorderOpacity { get; set; }

    [JsonPropertyName("accentColor")]
    public string? AccentColor { get; set; }

    [JsonPropertyName("textPrimary")]
    public string? TextPrimary { get; set; }

    [JsonPropertyName("textSecondary")]
    public string? TextSecondary { get; set; }

    [JsonPropertyName("textHeader")]
    public string? TextHeader { get; set; }

    [JsonPropertyName("textDate")]
    public string? TextDate { get; set; }

    [JsonPropertyName("pillBgOpacity")]
    public double? PillBgOpacity { get; set; }

    [JsonPropertyName("pillBorderOpacity")]
    public double? PillBorderOpacity { get; set; }

    [JsonPropertyName("cardRadius")]
    public float? CardRadius { get; set; }

    [JsonPropertyName("rowRadius")]
    public float? RowRadius { get; set; }

    [JsonPropertyName("headerRadius")]
    public float? HeaderRadius { get; set; }

    [JsonPropertyName("pillRadius")]
    public float? PillRadius { get; set; }

    [JsonPropertyName("padding")]
    public int? Padding { get; set; }

    [JsonPropertyName("rowHeight")]
    public int? RowHeight { get; set; }

    [JsonPropertyName("rowGap")]
    public int? RowGap { get; set; }

    [JsonPropertyName("headerHeight")]
    public int? HeaderHeight { get; set; }

    [JsonPropertyName("headerGap")]
    public int? HeaderGap { get; set; }
}
