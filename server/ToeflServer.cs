// TOEFL iBT Prep - local application server.
//
// A small, dependency-free web server for the practice platform. It serves the app from this
// folder to http://localhost only and stores progress as plain files in database/.
// It targets .NET Framework 4.x, which is part of every Windows 10 and Windows 11 installation,
// so nothing has to be installed. Build with server\build_server.bat (uses the C# compiler that
// ships with Windows). Written in C# 5 syntax on purpose so that compiler can build it.
//
// Usage: ToeflServer.exe [--root <folder>] [--port <n>] [--no-browser]

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace ToeflPrep
{
    internal static class Program
    {
        private const string Version = "1.0";
        private const int DefaultPort = 8765;
        private const int IdleExitMinutes = 45;

        private static string root;
        private static string storeDir;
        private static string recDir;
        private static string backupDir;
        private static int port;
        private static long lastRequestTicks = DateTime.UtcNow.Ticks;
        private static readonly object writeLock = new object();
        private static readonly ManualResetEvent quit = new ManualResetEvent(false);

        private static readonly Regex KeyRx = new Regex("^[A-Za-z0-9_.-]{1,80}$");
        private static readonly string[] StaticRoots = { "app", "data", "audio" };

        private static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" }, { ".css", "text/css; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" }, { ".svg", "image/svg+xml" },
            { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".ico", "image/x-icon" },
            { ".mp3", "audio/mpeg" }, { ".ogg", "audio/ogg" }, { ".wav", "audio/wav" },
            { ".webm", "audio/webm" }, { ".m4a", "audio/mp4" }, { ".woff2", "font/woff2" },
            { ".wasm", "application/wasm" }, { ".txt", "text/plain; charset=utf-8" },
            { ".onnx", "application/octet-stream" }, { ".bin", "application/octet-stream" }
        };

        private static int Main(string[] args)
        {
            bool openBrowser = true;
            port = DefaultPort;
            root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--no-browser") openBrowser = false;
                else if (args[i] == "--port" && i + 1 < args.Length) int.TryParse(args[++i], out port);
                else if (args[i] == "--root" && i + 1 < args.Length) root = Path.GetFullPath(args[++i]);
            }
            if (!File.Exists(Path.Combine(root, "app", "index.html")))
            {
                Console.WriteLine("Cannot find app\\index.html under " + root);
                Console.WriteLine("Keep ToeflServer.exe inside the 'server' folder of the TOEFL_IBT_Prep directory.");
                return 2;
            }
            storeDir = Path.Combine(root, "database", "store");
            recDir = Path.Combine(root, "database", "recordings");
            backupDir = Path.Combine(root, "backups");
            Directory.CreateDirectory(storeDir);
            Directory.CreateDirectory(recDir);
            Directory.CreateDirectory(backupDir);

            HttpListener listener = null;
            int first = port;
            for (; port < first + 25; port++)
            {
                if (IsOurServer(port))
                {
                    Console.WriteLine("TOEFL Prep is already running on port " + port + ". Opening it.");
                    if (openBrowser) OpenBrowser("http://localhost:" + port + "/app/index.html");
                    return 0;
                }
                try
                {
                    HttpListener l = new HttpListener();
                    l.Prefixes.Add("http://localhost:" + port + "/");
                    l.Start();
                    listener = l;
                    break;
                }
                catch (HttpListenerException) { }
            }
            if (listener == null)
            {
                Console.WriteLine("Could not open a local port between " + first + " and " + (first + 24) + ".");
                return 3;
            }

            string url = "http://localhost:" + port + "/app/index.html";
            Console.Title = "TOEFL iBT Prep server (keep this window open)";
            Console.WriteLine("==============================================================");
            Console.WriteLine("  TOEFL iBT Prep is running (offline, on this computer only)");
            Console.WriteLine("  Address : " + url);
            Console.WriteLine("  Data    : " + Path.Combine(root, "database"));
            Console.WriteLine("  Keep this window open while you practise.");
            Console.WriteLine("  Close this window (or press Ctrl+C) to stop.");
            Console.WriteLine("==============================================================");
            if (openBrowser) OpenBrowser(url);

            Thread accept = new Thread(delegate ()
            {
                while (listener.IsListening)
                {
                    try
                    {
                        HttpListenerContext ctx = listener.GetContext();
                        ThreadPool.QueueUserWorkItem(delegate { Handle(ctx); });
                    }
                    catch (HttpListenerException) { break; }
                    catch (ObjectDisposedException) { break; }
                    catch (InvalidOperationException) { break; }
                }
            });
            accept.IsBackground = true;
            accept.Start();

            Console.CancelKeyPress += delegate { quit.Set(); };
            while (!quit.WaitOne(30000))
            {
                TimeSpan idle = TimeSpan.FromTicks(DateTime.UtcNow.Ticks - Interlocked.Read(ref lastRequestTicks));
                if (idle.TotalMinutes > IdleExitMinutes)
                {
                    Console.WriteLine("No activity for " + IdleExitMinutes + " minutes - stopping.");
                    break;
                }
            }
            try { listener.Stop(); } catch { }
            return 0;
        }

        private static bool IsOurServer(int p)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://localhost:" + p + "/api/ping");
                req.Timeout = 700;
                req.Proxy = null;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (StreamReader r = new StreamReader(resp.GetResponseStream()))
                {
                    return r.ReadToEnd().Contains("toefl-prep");
                }
            }
            catch { return false; }
        }

        private static void OpenBrowser(string url)
        {
            string pf = Environment.GetEnvironmentVariable("ProgramFiles") ?? "";
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? "";
            string local = Environment.GetEnvironmentVariable("LocalAppData") ?? "";
            string[] candidates =
            {
                Path.Combine(pf86, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pf86, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(local, "Google\\Chrome\\Application\\chrome.exe")
            };
            foreach (string exe in candidates)
            {
                if (!File.Exists(exe)) continue;
                try
                {
                    Process.Start(exe, "--app=" + url + " --window-size=1360,900");
                    return;
                }
                catch { }
            }
            try { Process.Start(url); }
            catch { Console.WriteLine("Open this address in your browser: " + url); }
        }

        // ------------------------------------------------------------------ request handling

        private static void Handle(HttpListenerContext ctx)
        {
            Interlocked.Exchange(ref lastRequestTicks, DateTime.UtcNow.Ticks);
            HttpListenerRequest req = ctx.Request;
            HttpListenerResponse res = ctx.Response;
            try
            {
                res.Headers["X-Content-Type-Options"] = "nosniff";
                if (!req.IsLocal || !HostAllowed(req))
                {
                    Text(res, 403, "Forbidden");
                    return;
                }
                string path = Uri.UnescapeDataString(req.Url.AbsolutePath);
                if (path.StartsWith("/api/", StringComparison.Ordinal)) Api(req, res, path.Substring(5));
                else if (path == "/" || path == "/app" || path == "/app/") Redirect(res, "/app/index.html");
                else Static(req, res, path);
            }
            catch (Exception ex)
            {
                try { Text(res, 500, "Server error: " + ex.Message); } catch { }
            }
            finally
            {
                try { res.OutputStream.Close(); } catch { }
            }
        }

        private static bool HostAllowed(HttpListenerRequest req)
        {
            string host = req.Headers["Host"] ?? "";
            if (host != "localhost:" + port && host != "127.0.0.1:" + port) return false;
            string origin = req.Headers["Origin"];
            if (!string.IsNullOrEmpty(origin) && origin != "http://localhost:" + port && origin != "http://127.0.0.1:" + port) return false;
            return true;
        }

        private static void Static(HttpListenerRequest req, HttpListenerResponse res, string path)
        {
            if (req.HttpMethod != "GET" && req.HttpMethod != "HEAD") { Text(res, 405, "Method not allowed"); return; }
            string rel = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string full;
            if (rel.StartsWith("recordings" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            {
                full = SafeCombine(recDir, rel.Substring(11));
            }
            else
            {
                string top = rel.Split(Path.DirectorySeparatorChar)[0];
                if (Array.IndexOf(StaticRoots, top.ToLowerInvariant()) < 0) { Text(res, 404, "Not found"); return; }
                full = SafeCombine(root, rel);
            }
            if (full == null || !File.Exists(full)) { Text(res, 404, "Not found"); return; }

            string ext = Path.GetExtension(full);
            string mime;
            res.ContentType = Mime.TryGetValue(ext, out mime) ? mime : "application/octet-stream";
            bool media = ext == ".mp3" || ext == ".webm" || ext == ".ogg" || ext == ".wav" || ext == ".onnx" || ext == ".wasm" || ext == ".bin";
            res.Headers["Cache-Control"] = media ? "public, max-age=86400" : "no-cache";
            res.Headers["Accept-Ranges"] = "bytes";

            using (FileStream fs = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                long length = fs.Length, start = 0, end = length - 1;
                string range = req.Headers["Range"];
                if (!string.IsNullOrEmpty(range) && range.StartsWith("bytes=", StringComparison.Ordinal) && length > 0)
                {
                    string[] parts = range.Substring(6).Split('-');
                    long a, b;
                    bool okA = long.TryParse(parts[0], out a);
                    bool okB = parts.Length > 1 && long.TryParse(parts[1], out b) ? true : false;
                    b = 0;
                    if (parts.Length > 1) okB = long.TryParse(parts[1], out b);
                    if (okA) { start = a; if (okB) end = Math.Min(b, length - 1); }
                    else if (okB) { start = Math.Max(0, length - b); }
                    if (start > end || start >= length)
                    {
                        res.StatusCode = 416;
                        res.Headers["Content-Range"] = "bytes */" + length;
                        return;
                    }
                    res.StatusCode = 206;
                    res.Headers["Content-Range"] = "bytes " + start + "-" + end + "/" + length;
                }
                long count = length == 0 ? 0 : end - start + 1;
                res.ContentLength64 = count;
                if (req.HttpMethod == "HEAD") return;
                fs.Seek(start, SeekOrigin.Begin);
                byte[] buf = new byte[81920];
                while (count > 0)
                {
                    int n = fs.Read(buf, 0, (int)Math.Min(buf.Length, count));
                    if (n <= 0) break;
                    res.OutputStream.Write(buf, 0, n);
                    count -= n;
                }
            }
        }

        private static string SafeCombine(string baseDir, string rel)
        {
            try
            {
                string full = Path.GetFullPath(Path.Combine(baseDir, rel));
                string b = Path.GetFullPath(baseDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                return full.StartsWith(b, StringComparison.OrdinalIgnoreCase) ? full : null;
            }
            catch { return null; }
        }

        private static void Api(HttpListenerRequest req, HttpListenerResponse res, string route)
        {
            string method = req.HttpMethod;
            res.Headers["Cache-Control"] = "no-store";
            if (route == "ping")
            {
                Json(res, 200, "{\"ok\":true,\"app\":\"toefl-prep\",\"version\":\"" + Version + "\"}");
                return;
            }
            // Every other API call must come from the app itself (custom header blocks other sites).
            if (req.Headers["X-TOEFL-App"] != "1") { Text(res, 403, "Forbidden"); return; }

            if (route == "store" && method == "GET")
            {
                StringBuilder sb = new StringBuilder("[");
                foreach (string f in Directory.GetFiles(storeDir, "*.json"))
                {
                    if (sb.Length > 1) sb.Append(',');
                    sb.Append('"').Append(Path.GetFileNameWithoutExtension(f)).Append('"');
                }
                Json(res, 200, sb.Append(']').ToString());
                return;
            }
            if (route.StartsWith("store/", StringComparison.Ordinal))
            {
                string key = route.Substring(6);
                if (!KeyRx.IsMatch(key)) { Text(res, 400, "Bad key"); return; }
                string file = Path.Combine(storeDir, key + ".json");
                if (method == "GET")
                {
                    if (!File.Exists(file)) { Json(res, 200, "null"); return; }
                    Bytes(res, 200, "application/json; charset=utf-8", File.ReadAllBytes(file));
                }
                else if (method == "PUT")
                {
                    byte[] body = ReadBody(req, 64 * 1024 * 1024);
                    if (body == null) { Text(res, 413, "Too large"); return; }
                    AtomicWrite(file, body);
                    Json(res, 200, "{\"ok\":true}");
                }
                else if (method == "DELETE")
                {
                    lock (writeLock) { if (File.Exists(file)) File.Delete(file); }
                    Json(res, 200, "{\"ok\":true}");
                }
                else Text(res, 405, "Method not allowed");
                return;
            }
            if (route.StartsWith("recordings/", StringComparison.Ordinal))
            {
                string name = route.Substring(11);
                if (!KeyRx.IsMatch(name)) { Text(res, 400, "Bad name"); return; }
                string file = Path.Combine(recDir, name);
                if (method == "PUT")
                {
                    byte[] body = ReadBody(req, 40 * 1024 * 1024);
                    if (body == null) { Text(res, 413, "Too large"); return; }
                    AtomicWrite(file, body);
                    Json(res, 200, "{\"ok\":true}");
                }
                else if (method == "DELETE")
                {
                    lock (writeLock) { if (File.Exists(file)) File.Delete(file); }
                    Json(res, 200, "{\"ok\":true}");
                }
                else Text(res, 405, "Method not allowed");
                return;
            }
            if (route == "recordings" && method == "GET")
            {
                StringBuilder sb = new StringBuilder("[");
                foreach (string f in Directory.GetFiles(recDir))
                {
                    if (sb.Length > 1) sb.Append(',');
                    sb.Append("{\"name\":\"").Append(Path.GetFileName(f)).Append("\",\"bytes\":").Append(new FileInfo(f).Length).Append('}');
                }
                Json(res, 200, sb.Append(']').ToString());
                return;
            }
            if (route == "backup" && method == "POST")
            {
                // The app sends the complete backup bundle (JSON); the server just files it.
                byte[] body = ReadBody(req, 128 * 1024 * 1024);
                if (body == null) { Text(res, 413, "Too large"); return; }
                string name = "toefl_backup_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".json";
                AtomicWrite(Path.Combine(backupDir, name), body);
                Json(res, 200, "{\"ok\":true,\"name\":\"" + name + "\"}");
                return;
            }
            if (route == "backups" && method == "GET")
            {
                StringBuilder sb = new StringBuilder("[");
                string[] files = Directory.GetFiles(backupDir, "toefl_backup_*.json");
                Array.Sort(files);
                Array.Reverse(files);
                foreach (string f in files)
                {
                    if (sb.Length > 1) sb.Append(',');
                    sb.Append("{\"name\":\"").Append(Path.GetFileName(f)).Append("\",\"bytes\":").Append(new FileInfo(f).Length).Append('}');
                }
                Json(res, 200, sb.Append(']').ToString());
                return;
            }
            if (route.StartsWith("backups/", StringComparison.Ordinal) && method == "GET")
            {
                string name = route.Substring(8);
                string file = Path.Combine(backupDir, name);
                if (!KeyRx.IsMatch(name) || !File.Exists(file)) { Text(res, 404, "Not found"); return; }
                Bytes(res, 200, "application/json; charset=utf-8", File.ReadAllBytes(file));
                return;
            }
            if (route == "shutdown" && method == "POST")
            {
                Json(res, 200, "{\"ok\":true}");
                quit.Set();
                return;
            }
            Text(res, 404, "Unknown API route");
        }

        // ------------------------------------------------------------------ helpers

        private static byte[] ReadBody(HttpListenerRequest req, long max)
        {
            if (req.ContentLength64 > max) return null;
            using (MemoryStream ms = new MemoryStream())
            {
                byte[] buf = new byte[81920];
                int n;
                while ((n = req.InputStream.Read(buf, 0, buf.Length)) > 0)
                {
                    ms.Write(buf, 0, n);
                    if (ms.Length > max) return null;
                }
                return ms.ToArray();
            }
        }

        private static void AtomicWrite(string file, byte[] data)
        {
            lock (writeLock)
            {
                string tmp = file + ".tmp";
                File.WriteAllBytes(tmp, data);
                if (File.Exists(file))
                {
                    try { File.Replace(tmp, file, null); }
                    catch (IOException) { File.Copy(tmp, file, true); File.Delete(tmp); }
                }
                else File.Move(tmp, file);
            }
        }

        private static void Redirect(HttpListenerResponse res, string to)
        {
            res.StatusCode = 302;
            res.Headers["Location"] = to;
        }

        private static void Text(HttpListenerResponse res, int status, string s)
        {
            Bytes(res, status, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes(s));
        }

        private static void Json(HttpListenerResponse res, int status, string s)
        {
            Bytes(res, status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(s));
        }

        private static void Bytes(HttpListenerResponse res, int status, string type, byte[] data)
        {
            res.StatusCode = status;
            res.ContentType = type;
            res.ContentLength64 = data.Length;
            res.OutputStream.Write(data, 0, data.Length);
        }
    }
}
