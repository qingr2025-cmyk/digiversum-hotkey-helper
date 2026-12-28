$ErrorActionPreference = 'Stop'

if ($PSVersionTable.PSVersion.Major -ne 5) {
    throw 'This helper uses Windows PowerShell 5.1 for the built-in Windows OCR API.'
}

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$nativeSource = @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

namespace OcrHotkey
{
    public static class Native
    {
        public const uint WmHotKey = 0x0312;
        public const uint WmClearAndExit = 0x8001;
        public const uint ModNoRepeat = 0x4000;
        public const uint KeyEventUnicode = 0x0004;
        public const uint KeyEventKeyUp = 0x0002;
        private static volatile bool _ctrlCRequested;
        private static ConsoleCancelEventHandler _cancelHandler;
        private static readonly string GlyphSet = CreateGlyphSet();
        private static bool[,] _cachedAtlasMask;
        private static Rectangle[] _cachedGlyphBounds;
        private static string _cachedAtlasPath;
        private static readonly object AtlasLock = new object();

        private static string CreateGlyphSet()
        {
            char[] glyphs = new char[190];
            for (int index = 0; index < 95; index++)
                glyphs[index] = (char)(index + 32);
            for (int index = 95; index < glyphs.Length; index++)
                glyphs[index] = (char)(index + 66);
            return new string(glyphs);
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct Point
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct Message
        {
            public IntPtr Hwnd;
            public uint Id;
            public UIntPtr WParam;
            public IntPtr LParam;
            public uint Time;
            public Point Position;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KeyboardInput
        {
            public ushort VirtualKey;
            public ushort ScanCode;
            public uint Flags;
            public uint Time;
            public UIntPtr ExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MouseInput
        {
            public int X;
            public int Y;
            public uint MouseData;
            public uint Flags;
            public uint Time;
            public UIntPtr ExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct HardwareInput
        {
            public uint Message;
            public ushort ParameterLow;
            public ushort ParameterHigh;
        }

        [StructLayout(LayoutKind.Explicit)]
        private struct InputUnion
        {
            [FieldOffset(0)]
            public MouseInput Mouse;

            [FieldOffset(0)]
            public KeyboardInput Keyboard;

            [FieldOffset(0)]
            public HardwareInput Hardware;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Input
        {
            public uint Type;
            public InputUnion Data;
        }

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint virtualKey);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UnregisterHotKey(IntPtr window, int id);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern int GetMessage(ref Message message, IntPtr window, uint minimum, uint maximum);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool PostThreadMessage(uint threadId, uint message, UIntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint count, Input[] inputs, int inputSize);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        public static bool CtrlCRequested
        {
            get { return _ctrlCRequested; }
        }

        public static void InstallCtrlCHandler(uint threadId)
        {
            _ctrlCRequested = false;
            _cancelHandler = delegate(object sender, ConsoleCancelEventArgs args)
            {
                args.Cancel = true;
                _ctrlCRequested = true;
                PostThreadMessage(threadId, WmClearAndExit, UIntPtr.Zero, IntPtr.Zero);
            };
            Console.CancelKeyPress += _cancelHandler;
        }

        public static void RemoveCtrlCHandler()
        {
            if (_cancelHandler != null)
            {
                Console.CancelKeyPress -= _cancelHandler;
                _cancelHandler = null;
            }
        }

        public static void Capture(string path, int left, int top, int width, int height)
        {
            using (Bitmap bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb))
            using (Graphics graphics = Graphics.FromImage(bitmap))
            {
                graphics.CopyFromScreen(left, top, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
                bitmap.Save(path, ImageFormat.Png);
            }
        }

        private static bool[,] CreateAtlasMask(Bitmap atlas)
        {
            bool[,] mask = new bool[atlas.Height, atlas.Width];
            for (int y = 0; y < atlas.Height; y++)
            {
                for (int x = 0; x < atlas.Width; x++)
                {
                    Color pixel = atlas.GetPixel(x, y);
                    mask[y, x] = pixel.R + pixel.G + pixel.B >= 300;
                }
            }
            return mask;
        }

        private static Rectangle FindBounds(bool[,] mask, int startX, int startY, int width, int height)
        {
            int left = startX + width;
            int top = startY + height;
            int right = startX - 1;
            int bottom = startY - 1;

            for (int y = startY; y < startY + height; y++)
            {
                for (int x = startX; x < startX + width; x++)
                {
                    if (!mask[y, x])
                        continue;
                    if (x < left) left = x;
                    if (x > right) right = x;
                    if (y < top) top = y;
                    if (y > bottom) bottom = y;
                }
            }

            if (right < left || bottom < top)
                return Rectangle.Empty;
            return Rectangle.FromLTRB(left, top, right + 1, bottom + 1);
        }

        private static void EnsureAtlasLoaded(string atlasPath)
        {
            lock (AtlasLock)
            {
                if (_cachedAtlasMask != null && String.Equals(_cachedAtlasPath, atlasPath, StringComparison.OrdinalIgnoreCase))
                    return;

                using (Bitmap atlas = new Bitmap(atlasPath))
                {
                    if (atlas.Width < 10 * 200 || atlas.Height < 19 * 256)
                        throw new InvalidOperationException("The Atkinson glyph atlas has an unexpected size.");

                    _cachedAtlasMask = CreateAtlasMask(atlas);
                    _cachedGlyphBounds = new Rectangle[GlyphSet.Length];
                    for (int index = 0; index < GlyphSet.Length; index++)
                    {
                        int column = index % 10;
                        int row = index / 10;
                        _cachedGlyphBounds[index] = FindBounds(_cachedAtlasMask, column * 200, row * 256, 200, 256);
                    }
                    _cachedAtlasPath = atlasPath;
                }
            }
        }

        private static bool[,] CreateScreenMask(Bitmap screenshot)
        {
            Color[] corners = new Color[] {
                screenshot.GetPixel(0, 0),
                screenshot.GetPixel(screenshot.Width - 1, 0),
                screenshot.GetPixel(0, screenshot.Height - 1),
                screenshot.GetPixel(screenshot.Width - 1, screenshot.Height - 1)
            };
            int red = 0;
            int green = 0;
            int blue = 0;
            for (int i = 0; i < corners.Length; i++)
            {
                red += corners[i].R;
                green += corners[i].G;
                blue += corners[i].B;
            }
            red /= corners.Length;
            green /= corners.Length;
            blue /= corners.Length;

            bool[,] foreground = new bool[screenshot.Height, screenshot.Width];
            bool[,] warm = new bool[screenshot.Height, screenshot.Width];
            int[] warmByColumn = new int[screenshot.Width];
            int[] warmByRow = new int[screenshot.Height];
            int warmLeft = screenshot.Width;
            int warmTop = screenshot.Height;
            int warmRight = -1;
            int warmBottom = -1;
            int firstWarmLeft = Math.Min(75, screenshot.Width);
            int firstWarmTop = screenshot.Height;
            int firstWarmRight = -1;
            int firstWarmBottom = -1;
            for (int y = 0; y < screenshot.Height; y++)
            {
                for (int x = 0; x < screenshot.Width; x++)
                {
                    Color pixel = screenshot.GetPixel(x, y);
                    int distance = Math.Abs(pixel.R - red) + Math.Abs(pixel.G - green) + Math.Abs(pixel.B - blue);
                    bool screenEdge = x < 2 || x >= screenshot.Width - 2;
                    int maximum = Math.Max(pixel.R, Math.Max(pixel.G, pixel.B));
                    bool warmPixel = pixel.R > pixel.G + 35 && pixel.R > pixel.B + 35 && maximum >= 90;
                    warm[y, x] = warmPixel;
                    if (warmPixel)
                    {
                        warmByColumn[x]++;
                        warmByRow[y]++;
                        if (x < warmLeft) warmLeft = x;
                        if (x > warmRight) warmRight = x;
                        if (y < warmTop) warmTop = y;
                        if (y > warmBottom) warmBottom = y;
                        if (x < Math.Min(75, screenshot.Width))
                        {
                            if (x < firstWarmLeft) firstWarmLeft = x;
                            if (x > firstWarmRight) firstWarmRight = x;
                            if (y < firstWarmTop) firstWarmTop = y;
                            if (y > firstWarmBottom) firstWarmBottom = y;
                        }
                    }
                    foreground[y, x] = !screenEdge && Math.Min(pixel.R, Math.Min(pixel.G, pixel.B)) >= 150 && maximum - Math.Min(pixel.R, Math.Min(pixel.G, pixel.B)) <= 55;
                }
            }

            bool[] borderColumns = new bool[screenshot.Width];
            bool[] borderRows = new bool[screenshot.Height];
            for (int x = 0; x < screenshot.Width; x++)
                borderColumns[x] = warmByColumn[x] >= Math.Max(8, (int)(screenshot.Height * 0.55));
            for (int y = 0; y < screenshot.Height; y++)
                borderRows[y] = warmByRow[y] >= Math.Max(14, (int)(screenshot.Width * 0.015));

            bool hasWarmFrame = warmRight - warmLeft >= 20 && warmBottom - warmTop >= 15 &&
                warmRight - warmLeft <= screenshot.Height * 2;
            bool hasFirstWarmFrame = firstWarmRight - firstWarmLeft >= 20 &&
                firstWarmBottom - firstWarmTop >= screenshot.Height * 0.65 &&
                firstWarmRight - firstWarmLeft <= screenshot.Height;
            bool[] fullHeightColumns = new bool[screenshot.Width];
            for (int x = 0; x < screenshot.Width; x++)
            {
                int count = 0;
                for (int y = 0; y < screenshot.Height; y++)
                    if (foreground[y, x]) count++;
                fullHeightColumns[x] = count >= screenshot.Height * 0.65;
            }

            bool[,] mask = new bool[screenshot.Height, screenshot.Width];
            for (int y = 0; y < screenshot.Height; y++)
            {
                for (int x = 0; x < screenshot.Width; x++)
                {
                    bool frameEdge = false;
                    if (hasFirstWarmFrame)
                    {
                        bool nearVerticalEdge = (Math.Abs(x - firstWarmLeft) <= 4 || Math.Abs(x - firstWarmRight) <= 4) && y >= firstWarmTop - 2 && y <= firstWarmBottom + 2;
                        bool nearHorizontalEdge = (Math.Abs(y - firstWarmTop) <= 4 || Math.Abs(y - firstWarmBottom) <= 4) && x >= firstWarmLeft - 2 && x <= firstWarmRight + 2;
                        frameEdge = nearVerticalEdge || nearHorizontalEdge;
                    }
                    bool redLine = warm[y, x] && borderColumns[x];
                    bool selectedInk = hasFirstWarmFrame && x > firstWarmLeft + 4 && x < firstWarmRight - 4 && y > firstWarmTop + 4 && y < firstWarmBottom - 4 && warm[y, x];
                    mask[y, x] = (foreground[y, x] || selectedInk) && !frameEdge && !redLine && !fullHeightColumns[x];
                }
            }
            return mask;
        }

        private static bool ColumnHasInk(bool[,] mask, int x, int top, int height)
        {
            for (int y = top; y < top + height; y++)
            {
                if (mask[y, x])
                    return true;
            }
            return false;
        }

        private static char MatchGlyph(bool[,] screenMask, Rectangle screenBounds)
        {
            if (screenBounds.IsEmpty || screenBounds.Width < 2 || screenBounds.Height < 4)
                return '\0';

            double screenAspect = (double)screenBounds.Width / (double)screenBounds.Height;
            double bestScore = 0.0;
            double secondScore = 0.0;
            int bestIndex = -1;

            for (int index = 0; index < GlyphSet.Length; index++)
            {
                Rectangle glyphBounds = _cachedGlyphBounds[index];
                if (glyphBounds.IsEmpty)
                    continue;

                double glyphAspect = (double)glyphBounds.Width / (double)glyphBounds.Height;
                if (screenBounds.Height < screenMask.GetLength(0) * 0.36 && index >= 33 && index <= 58) continue;
                double aspectDifference = Math.Abs(Math.Log(screenAspect / glyphAspect));
                if (aspectDifference > 0.65)
                    continue;

                int intersection = 0;
                int screenPixels = 0;
                int glyphPixels = 0;
                for (int y = 0; y < screenBounds.Height; y++)
                {
                    int templateY = glyphBounds.Y + Math.Min(glyphBounds.Height - 1,
                        (int)(((long)(2 * y + 1) * glyphBounds.Height) / (2 * screenBounds.Height)));
                    for (int x = 0; x < screenBounds.Width; x++)
                    {
                        int templateX = glyphBounds.X + Math.Min(glyphBounds.Width - 1,
                            (int)(((long)(2 * x + 1) * glyphBounds.Width) / (2 * screenBounds.Width)));
                        bool screenPixel = screenMask[screenBounds.Y + y, screenBounds.X + x];
                        bool glyphPixel = _cachedAtlasMask[templateY, templateX];
                        if (screenPixel) screenPixels++;
                        if (glyphPixel) glyphPixels++;
                        if (screenPixel && glyphPixel) intersection++;
                    }
                }

                if (screenPixels + glyphPixels == 0)
                    continue;
                double dice = (2.0 * intersection) / (screenPixels + glyphPixels);
                double score = dice * Math.Max(0.0, 1.0 - aspectDifference * 0.25);
                if (score > bestScore)
                {
                    secondScore = bestScore;
                    bestScore = score;
                    bestIndex = index;
                }
                else if (score > secondScore)
                {
                    secondScore = score;
                }
            }

            if (bestIndex < 0 || bestScore < 0.42 || bestScore - secondScore < 0.010)
                return '\0';
            return GlyphSet[bestIndex];
        }

        private static List<Rectangle> FindInkRuns(bool[,] mask, Rectangle bounds)
        {
            List<Rectangle> runs = new List<Rectangle>();
            int x = bounds.Left;
            while (x < bounds.Right)
            {
                while (x < bounds.Right && !ColumnHasInk(mask, x, bounds.Top, bounds.Height))
                    x++;
                if (x >= bounds.Right)
                    break;

                int start = x;
                while (x < bounds.Right && ColumnHasInk(mask, x, bounds.Top, bounds.Height))
                    x++;
                Rectangle run = FindBounds(mask, start, bounds.Top, x - start, bounds.Height);
                if (!run.IsEmpty)
                    runs.Add(run);
            }
            return runs;
        }

        private static char MatchHighlightedGlyph(Bitmap screenshot)
        {
            int scanWidth = Math.Min(45, screenshot.Width);
            int warmLeft = scanWidth;
            int warmTop = screenshot.Height;
            int warmRight = -1;
            int warmBottom = -1;
            for (int y = 0; y < screenshot.Height; y++)
            {
                for (int x = 0; x < scanWidth; x++)
                {
                    Color pixel = screenshot.GetPixel(x, y);
                    int maximum = Math.Max(pixel.R, Math.Max(pixel.G, pixel.B));
                    bool warmPixel = pixel.R > pixel.G + 35 && pixel.R > pixel.B + 35 && maximum >= 90;
                    if (!warmPixel)
                        continue;
                    if (x < warmLeft) warmLeft = x;
                    if (x > warmRight) warmRight = x;
                    if (y < warmTop) warmTop = y;
                    if (y > warmBottom) warmBottom = y;
                }
            }

            int warmWidth = warmRight - warmLeft;
            int warmHeight = warmBottom - warmTop;
            if (warmWidth < 20 || warmWidth > screenshot.Height || warmHeight < screenshot.Height * 0.65)
                return '\0';

            int left = warmLeft + 6;
            int right = warmRight - 7;
            int top = warmTop + 10;
            int bottom = warmBottom - 10;
            if (right <= left || bottom <= top)
                return '\0';

            bool[,] selectedMask = new bool[screenshot.Height, screenshot.Width];
            for (int y = top; y < bottom; y++)
            {
                for (int x = left; x < right; x++)
                {
                    Color pixel = screenshot.GetPixel(x, y);
                    int maximum = Math.Max(pixel.R, Math.Max(pixel.G, pixel.B));
                    selectedMask[y, x] = pixel.R > pixel.G + 35 && pixel.R > pixel.B + 35 && maximum >= 90;
                }
            }

            Rectangle glyphBounds = FindBounds(selectedMask, left, top, right - left, bottom - top);
            return MatchGlyph(selectedMask, glyphBounds);
        }

        public static string MatchAtkinsonText(string screenshotPath, string atlasPath)
        {
            EnsureAtlasLoaded(atlasPath);
            using (Bitmap screenshot = new Bitmap(screenshotPath))
            {
                bool[,] screenMask = CreateScreenMask(screenshot);
                Rectangle textBounds = FindBounds(screenMask, 0, 0, screenshot.Width, screenshot.Height);
                if (textBounds.IsEmpty)
                    return String.Empty;

                List<Rectangle> inkRuns = FindInkRuns(screenMask, textBounds);
                List<double> centers = new List<double>();
                int nominalGlyphHeight = 0;
                for (int index = 0; index < inkRuns.Count; index++)
                {
                    Rectangle run = inkRuns[index];
                    if (run.Height >= 8 && run.Width >= 4 && run.Width <= screenshot.Height)
                    {
                        centers.Add(run.Left + run.Width / 2.0);
                        if (run.Height > nominalGlyphHeight)
                            nominalGlyphHeight = run.Height;
                    }
                }

                if (centers.Count == 0)
                    return String.Empty;

                List<double> pitchSamples = new List<double>();
                for (int index = 1; index < centers.Count; index++)
                {
                    double gap = centers[index] - centers[index - 1];
                    if (gap > nominalGlyphHeight * 0.35 && gap < nominalGlyphHeight * 1.35)
                        pitchSamples.Add(gap);
                }

                double pitch = nominalGlyphHeight * 0.70;
                if (pitchSamples.Count > 0)
                {
                    pitchSamples.Sort();
                    int middle = pitchSamples.Count / 2;
                    pitch = pitchSamples.Count % 2 == 0
                        ? (pitchSamples[middle - 1] + pitchSamples[middle]) / 2.0
                        : pitchSamples[middle];
                }
                if (pitch < 4.0)
                    return String.Empty;

                List<int> cellPositions = new List<int>();
                cellPositions.Add(0);
                for (int index = 1; index < centers.Count; index++)
                {
                    int steps = (int)Math.Round((centers[index] - centers[index - 1]) / pitch, MidpointRounding.AwayFromZero);
                    if (steps < 1) steps = 1;
                    cellPositions.Add(cellPositions[index - 1] + steps);
                }

                double meanPosition = 0.0;
                double meanCell = 0.0;
                for (int index = 0; index < centers.Count; index++)
                {
                    meanPosition += centers[index];
                    meanCell += cellPositions[index];
                }
                meanPosition /= centers.Count;
                meanCell /= centers.Count;

                double numerator = 0.0;
                double denominator = 0.0;
                for (int index = 0; index < centers.Count; index++)
                {
                    double cellOffset = cellPositions[index] - meanCell;
                    numerator += cellOffset * (centers[index] - meanPosition);
                    denominator += cellOffset * cellOffset;
                }
                if (denominator > 0.0)
                    pitch = numerator / denominator;
                if (pitch < 4.0)
                    return String.Empty;

                double origin = 0.0;
                for (int index = 0; index < centers.Count; index++)
                    origin += centers[index] - cellPositions[index] * pitch;
                origin /= centers.Count;

                StringBuilder recognized = new StringBuilder();
                for (int cell = 0; cell <= cellPositions[cellPositions.Count - 1]; cell++)
                {
                    double center = origin + cell * pitch;
                    int left = (int)Math.Floor(center - pitch / 2.0);
                    int right = (int)Math.Ceiling(center + pitch / 2.0);
                    if (left < 0) left = 0;
                    if (right > screenshot.Width) right = screenshot.Width;
                    if (right <= left)
                        return String.Empty;

                    Rectangle cellBounds = FindBounds(screenMask, left, 0, right - left, screenshot.Height);
                    if (cellBounds.IsEmpty)
                    {
                        recognized.Append(' ');
                        continue;
                    }

                    char glyph = MatchGlyph(screenMask, cellBounds);
                    if (glyph == '\0' && cell == 0)
                        glyph = MatchHighlightedGlyph(screenshot);
                    if (glyph == '\0')
                        return String.Empty;
                    recognized.Append(glyph);
                }

                return recognized.ToString().Trim();
            }
        }

        public static string DebugAtkinsonText(string screenshotPath, string atlasPath)
        {
            EnsureAtlasLoaded(atlasPath);
            using (Bitmap screenshot = new Bitmap(screenshotPath))
            {
                bool[,] screenMask = CreateScreenMask(screenshot);
                Rectangle textBounds = FindBounds(screenMask, 0, 0, screenshot.Width, screenshot.Height);
                StringBuilder details = new StringBuilder();
                details.Append("bounds=").Append(textBounds.Width).Append('x').Append(textBounds.Height);
                if (textBounds.IsEmpty)
                    return details.Append(" no foreground").ToString();

                List<Rectangle> runs = FindInkRuns(screenMask, textBounds);
                List<double> centers = new List<double>();
                int nominalGlyphHeight = 0;
                for (int index = 0; index < runs.Count; index++)
                {
                    Rectangle run = runs[index];
                    if (run.Height >= 8 && run.Width >= 4 && run.Width <= screenshot.Height)
                    {
                        centers.Add(run.Left + run.Width / 2.0);
                        if (run.Height > nominalGlyphHeight)
                            nominalGlyphHeight = run.Height;
                    }
                }

                List<double> pitchSamples = new List<double>();
                for (int index = 1; index < centers.Count; index++)
                {
                    double gap = centers[index] - centers[index - 1];
                    if (gap > nominalGlyphHeight * 0.35 && gap < nominalGlyphHeight * 1.35)
                        pitchSamples.Add(gap);
                }
                double pitch = nominalGlyphHeight * 0.70;
                if (pitchSamples.Count > 0)
                {
                    pitchSamples.Sort();
                    int middle = pitchSamples.Count / 2;
                    pitch = pitchSamples.Count % 2 == 0 ? (pitchSamples[middle - 1] + pitchSamples[middle]) / 2.0 : pitchSamples[middle];
                }
                List<int> cellPositions = new List<int>();
                cellPositions.Add(0);
                for (int index = 1; index < centers.Count; index++)
                {
                    int steps = (int)Math.Round((centers[index] - centers[index - 1]) / pitch, MidpointRounding.AwayFromZero);
                    if (steps < 1) steps = 1;
                    cellPositions.Add(cellPositions[index - 1] + steps);
                }

                double meanPosition = 0.0;
                double meanCell = 0.0;
                for (int index = 0; index < runs.Count; index++)
                {
                    if (runs[index].Height >= 8 && runs[index].Width >= 4 && runs[index].Width <= screenshot.Height)
                    {
                        meanPosition += runs[index].Left + runs[index].Width / 2.0;
                        meanCell += cellPositions[centers.IndexOf(runs[index].Left + runs[index].Width / 2.0)];
                    }
                }
                meanPosition /= centers.Count;
                meanCell /= centers.Count;
                double numerator = 0.0;
                double denominator = 0.0;
                for (int index = 0; index < centers.Count; index++)
                {
                    double offset = cellPositions[index] - meanCell;
                    numerator += offset * (centers[index] - meanPosition);
                    denominator += offset * offset;
                }
                if (denominator > 0.0)
                    pitch = numerator / denominator;
                double origin = 0.0;
                for (int index = 0; index < centers.Count; index++)
                    origin += centers[index] - cellPositions[index] * pitch;
                origin /= centers.Count;
                details.Append(" pitch=").Append(pitch.ToString("0.00")).Append(" origin=").Append(origin.ToString("0.00"));

                for (int cell = 0; cell <= cellPositions[cellPositions.Count - 1]; cell++)
                {
                    double center = origin + cell * pitch;
                    int left = Math.Max(0, (int)Math.Floor(center - pitch / 2.0));
                    int right = Math.Min(screenshot.Width, (int)Math.Ceiling(center + pitch / 2.0));
                    Rectangle bounds = FindBounds(screenMask, left, 0, right - left, screenshot.Height);
                    char glyph = bounds.IsEmpty ? ' ' : MatchGlyph(screenMask, bounds);
                    if (glyph == '\0' && cell == 0)
                        glyph = MatchHighlightedGlyph(screenshot);
                    details.Append(" | ").Append(cell).Append('@').Append(left).Append(':');
                    details.Append(bounds.Width).Append('x').Append(bounds.Height).Append("=").Append(glyph == '\0' ? "?" : glyph.ToString());
                }
                return details.ToString();
            }
        }

        public static void SendUnicodeCharacter(char value)
        {
            Input[] inputs = new Input[2];
            inputs[0].Type = 1;
            inputs[0].Data.Keyboard.VirtualKey = 0;
            inputs[0].Data.Keyboard.ScanCode = value;
            inputs[0].Data.Keyboard.Flags = KeyEventUnicode;
            inputs[1].Type = 1;
            inputs[1].Data.Keyboard.VirtualKey = 0;
            inputs[1].Data.Keyboard.ScanCode = value;
            inputs[1].Data.Keyboard.Flags = KeyEventUnicode | KeyEventKeyUp;

            uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input)));
            if (sent != inputs.Length)
            {
                int error = Marshal.GetLastWin32Error();
                throw new Win32Exception(error, "Windows could not type a character (SendInput error " + error + ").");
            }
        }
    }
}
'@

Add-Type -TypeDefinition $nativeSource -ReferencedAssemblies System.Drawing
[void][OcrHotkey.Native]::SetProcessDPIAware()

$script:CaptureFolder = Join-Path $PSScriptRoot 'captures'
$script:GlyphAtlasPath = Join-Path $PSScriptRoot 'Atkinson-Glyph-Atlas.png'
if (-not (Test-Path -LiteralPath $script:CaptureFolder)) {
    New-Item -ItemType Directory -Path $script:CaptureFolder | Out-Null
}

$script:CaptureOne = Join-Path $script:CaptureFolder 'capture-1.png'
$script:CaptureTwo = Join-Path $script:CaptureFolder 'capture-2.png'
$script:CaptureLeft = 380
$script:CaptureTop = 290
$script:CaptureWidth = 1054
$script:CaptureHeight = 55
$script:TypeDelayMilliseconds = 60

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]

$script:WinRtAsTask = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object {
        $_.Name -eq 'AsTask' -and
        $_.IsGenericMethodDefinition -and
        $_.GetGenericArguments().Length -eq 1 -and
        $_.GetParameters().Length -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } |
    Select-Object -First 1

if ($null -eq $script:WinRtAsTask) {
    throw 'Could not initialize the Windows OCR runtime.'
}

function Wait-WinRtOperation {
    param(
        [Parameter(Mandatory = $true)]$Operation,
        [Parameter(Mandatory = $true)][Type]$ResultType
    )

    $closedMethod = $script:WinRtAsTask.MakeGenericMethod($ResultType)
    $task = $closedMethod.Invoke($null, @($Operation))
    return $task.GetAwaiter().GetResult()
}

function Get-OcrText {
    param([Parameter(Mandatory = $true)][string]$ImagePath)

    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -eq $engine) {
        throw 'Windows OCR is unavailable for the languages installed on this PC. Add an OCR language in Windows Settings, then restart this helper.'
    }

    $file = Wait-WinRtOperation `
        ([Windows.Storage.StorageFile]::GetFileFromPathAsync([System.IO.Path]::GetFullPath($ImagePath))) `
        ([Windows.Storage.StorageFile])
    $stream = Wait-WinRtOperation `
        ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) `
        ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Wait-WinRtOperation `
        ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) `
        ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Wait-WinRtOperation `
        ($decoder.GetSoftwareBitmapAsync()) `
        ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-WinRtOperation `
        ($engine.RecognizeAsync($bitmap)) `
        ([Windows.Media.Ocr.OcrResult])

    return [string]$result.Text
}

function Get-NextCaptureNumber {
    $counterPath = Join-Path $script:CaptureFolder 'last-number.txt'
    $lastNumber = 0

    if (Test-Path -LiteralPath $counterPath) {
        $storedNumber = [System.IO.File]::ReadAllText($counterPath).Trim()
        if ($storedNumber -notmatch '^\d+$') {
            throw 'The capture counter file is invalid. Press 3 to clear captures and reset it.'
        }
        $lastNumber = [int]$storedNumber
    }

    return ($lastNumber + 1)
}

function Set-LastCaptureNumber {
    param([Parameter(Mandatory = $true)][int]$Number)

    $counterPath = Join-Path $script:CaptureFolder 'last-number.txt'
    [System.IO.File]::WriteAllText($counterPath, [string]$Number, [System.Text.Encoding]::ASCII)
}

function Clear-CaptureFolder {
    if (-not (Test-Path -LiteralPath $script:CaptureFolder)) {
        New-Item -ItemType Directory -Path $script:CaptureFolder | Out-Null
    }

    $files = @(Get-ChildItem -LiteralPath $script:CaptureFolder -File -Force)
    foreach ($file in $files) {
        Remove-Item -LiteralPath $file.FullName -Force
    }

    Write-Host ('Cleared ' + $files.Count + ' file(s) from captures.') -ForegroundColor DarkGray
}

function Remove-PreviousNumberedCapture {
    param([Parameter(Mandatory = $true)][int]$Number)

    if ($Number -le 1) {
        return
    }

    $previousPath = Join-Path $script:CaptureFolder (($Number - 1).ToString() + '.png')
    if (Test-Path -LiteralPath $previousPath) {
        Remove-Item -LiteralPath $previousPath -Force
        Write-Host ('Deleted previous screenshot ' + ($Number - 1) + '.png.') -ForegroundColor DarkGray
    }
}

function Invoke-CaptureAndType {
    param(
        [Parameter(Mandatory = $true)][int]$TriggerKey,
        [Parameter(Mandatory = $true)][bool]$UseAtkinson
    )

    $number = Get-NextCaptureNumber
    $path = Join-Path $script:CaptureFolder ($number.ToString() + '.png')
    if (Test-Path -LiteralPath $path) {
        Remove-Item -LiteralPath $path -Force
    }

    [OcrHotkey.Native]::Capture(
        $Path,
        $script:CaptureLeft,
        $script:CaptureTop,
        $script:CaptureWidth,
        $script:CaptureHeight
    )
    Set-LastCaptureNumber -Number $number

    try {
        $text = ''
        if ($UseAtkinson -and (Test-Path -LiteralPath $script:GlyphAtlasPath)) {
            try {
                $text = [OcrHotkey.Native]::MatchAtkinsonText($Path, $script:GlyphAtlasPath)
                if (-not [string]::IsNullOrWhiteSpace($text)) {
                    Write-Host ('Atkinson font match: ' + $text) -ForegroundColor DarkGray
                }
            }
            catch {
                Write-Host ('Atkinson font match skipped: ' + $_.Exception.Message) -ForegroundColor DarkGray
            }
        }

        if (-not $UseAtkinson) {
            $text = Get-OcrText -ImagePath $Path
            $text = [System.Text.RegularExpressions.Regex]::Replace($text, '[\r\n]+', ' ').Trim()
            Write-Host 'Windows OCR finished.' -ForegroundColor DarkGray
        }

        if ([string]::IsNullOrWhiteSpace($text)) {
            if ($UseAtkinson) {
                Write-Host ('Key ' + $TriggerKey + ': Atkinson matching could not confidently read this line. Press the same key again for Windows OCR.') -ForegroundColor Yellow
                if ((Test-Path -LiteralPath $Path) -and (Test-Path -LiteralPath $script:GlyphAtlasPath)) {
                    try {
                        $details = [OcrHotkey.Native]::DebugAtkinsonText($Path, $script:GlyphAtlasPath)
                        Write-Host ('Atkinson diagnostics: ' + $details) -ForegroundColor DarkYellow
                    }
                    catch {
                        Write-Host ('Atkinson diagnostics failed: ' + $_.Exception.Message) -ForegroundColor DarkYellow
                    }
                }
            }
            else {
                Write-Host ('Key ' + $TriggerKey + ': Windows OCR did not recognize text.') -ForegroundColor Yellow
            }
            return $number
        }

        Write-Host ('Key ' + $TriggerKey + ': typing OCR text from ' + $number + '.png into the currently focused field.') -ForegroundColor Green
        foreach ($character in $text.ToCharArray()) {
            if ([OcrHotkey.Native]::CtrlCRequested) {
                break
            }
            [OcrHotkey.Native]::SendUnicodeCharacter($character)
            Start-Sleep -Milliseconds $script:TypeDelayMilliseconds
        }
        Write-Host ('Key ' + $TriggerKey + ': finished. Screenshot is ' + [System.IO.Path]::GetFileName($Path) + '.') -ForegroundColor DarkGray
        return $number
    }
    finally {
        if ($TriggerKey -eq 2) {
            Remove-PreviousNumberedCapture -Number $number
        }
    }
}

$bindings = @(
    @{ Id = 2; Key = '2'; VirtualKey = 0x32 },
    @{ Id = 3; Key = '3'; VirtualKey = 0x33 }
)
$script:EnginePressCounts = @{ '1' = 0; '2' = 0 }
$registeredIds = New-Object 'System.Collections.Generic.List[int]'

try {
    foreach ($binding in $bindings) {
        $registered = [OcrHotkey.Native]::RegisterHotKey(
            [IntPtr]::Zero,
            [int]$binding.Id,
            [uint32][OcrHotkey.Native]::ModNoRepeat,
            [uint32]$binding.VirtualKey
        )
        if (-not $registered) {
            $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
            throw ('Could not register key ' + $binding.Key + ' (Windows error ' + $code + '). Close the app using that hotkey and restart.')
        }
        $registeredIds.Add([int]$binding.Id)
    }
    $mainThreadId = [OcrHotkey.Native]::GetCurrentThreadId()
    [OcrHotkey.Native]::InstallCtrlCHandler($mainThreadId)

    Write-Host 'OCR hotkey helper is ready.' -ForegroundColor Cyan
    Write-Host '1 on the Digiversum page is handled by the browser extension and reads .tf-aktuell/.tf-rest.'
    Write-Host '2 = capture and type. Key 2 uses Atkinson on odd presses and Windows OCR on even presses. 3 clears captures.'
    Write-Host 'Click the destination input field first. Ctrl+C clears captures and exits.'
    Write-Host 'Atkinson mode matches each glyph across a line against the Atkinson Mono atlas.'
    Write-Host ('Capture area: left ' + $script:CaptureLeft + ', top ' + $script:CaptureTop + ', width ' + $script:CaptureWidth + ', height ' + $script:CaptureHeight + '.')
    Write-Host ('Temporary screenshots: ' + $script:CaptureFolder)

    while ($true) {
        $message = New-Object OcrHotkey.Native+Message
        $messageResult = [OcrHotkey.Native]::GetMessage([ref]$message, [IntPtr]::Zero, 0, 0)
        if ($messageResult -eq -1) {
            $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
            throw ('Windows stopped delivering hotkeys (error ' + $code + ').')
        }
        if ($messageResult -eq 0) {
            break
        }
        if ($message.Id -eq [OcrHotkey.Native]::WmClearAndExit) {
            Clear-CaptureFolder
            Write-Host 'Ctrl+C cleared captures. Exiting.' -ForegroundColor Cyan
            break
        }
        if ($message.Id -ne [OcrHotkey.Native]::WmHotKey) {
            continue
        }

        $hotkeyId = [int]$message.WParam.ToUInt64()
        try {
            switch ($hotkeyId) {
                1 {
                    $keyName = '1'
                    $script:EnginePressCounts[$keyName] = [int]$script:EnginePressCounts[$keyName] + 1
                    $useAtkinson = ([int]$script:EnginePressCounts[$keyName] % 2 -eq 1)
                    [void](Invoke-CaptureAndType -TriggerKey 1 -UseAtkinson $useAtkinson)
                }
                2 {
                    $keyName = '2'
                    $script:EnginePressCounts[$keyName] = [int]$script:EnginePressCounts[$keyName] + 1
                    $useAtkinson = ([int]$script:EnginePressCounts[$keyName] % 2 -eq 1)
                    [void](Invoke-CaptureAndType -TriggerKey 2 -UseAtkinson $useAtkinson)
                }
                3 {
                    Clear-CaptureFolder
                }
            }
        }
        catch {
            Write-Host ('Action failed: ' + $_.Exception.Message) -ForegroundColor Red
        }
    }
}
finally {
    [OcrHotkey.Native]::RemoveCtrlCHandler()
    foreach ($id in $registeredIds) {
        [void][OcrHotkey.Native]::UnregisterHotKey([IntPtr]::Zero, $id)
    }
}
