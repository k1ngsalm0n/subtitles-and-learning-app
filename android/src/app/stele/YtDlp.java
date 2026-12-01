package app.stele;

import android.content.Context;
import android.os.Build;
import android.system.ErrnoException;
import android.system.Os;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * yt-dlp on the phone itself, so a pasted link imports with no computer.
 *
 * What's in the APK (scripts/fetch-android-ytdlp.mjs, from youtubedl-android):
 *  - lib/ABI/libpython.so      Python, as a program. Android only lets an app
 *                              run programs from its native-library folder,
 *                              hence the lib*.so names and extractNativeLibs.
 *  - lib/ABI/libpython.zip.so  the Python install, unpacked here on first run.
 *  - lib/ABI/libqjs.so         QuickJS: the JavaScript runtime yt-dlp needs
 *                              for YouTube, where a computer uses deno.
 *  - assets/ytdlp/yt-dlp       yt-dlp's zipapp, replaced by update() with
 *                              the newest nightly (YouTube breaks old copies).
 *
 * The zip holds symlinks (libz.so.1 -> libz.so.1.3.1, …) that java.util.zip
 * can't see, so their Unix modes are read from the central directory: written
 * as plain files, Python couldn't load zlib and yt-dlp didn't start.
 */
final class YtDlp {
    interface Lines { void line(String line); }
    interface Progress { void update(long done, long total); }

    /** Thrown with a sentence for the reader. */
    static final class Failure extends Exception {
        Failure(String message) { super(message); }
    }

    // A tiny, permanent video (19 s, ~600 KB): "Me at the zoo".
    static final String TEST_URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
    static final String UPDATE_URL = "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp";
    // One file with picture and sound (there's no ffmpeg to join two), MP4
    // first because every WebView plays it; YouTube's is format 18, 360p.
    // A site with only separate streams gets its sound, which still studies.
    static final String FORMAT = "18/best[ext=mp4][vcodec!=none][acodec!=none][height<=720]"
            + "/best[vcodec!=none][acodec!=none][height<=720]/best[vcodec!=none][acodec!=none]"
            + "/bestaudio[ext=m4a]/bestaudio";
    static final Pattern JOB = Pattern.compile("[A-Za-z0-9_-]{6,64}");
    static final Pattern OUT_NAME = Pattern.compile("[A-Za-z0-9_-]{6,64}\\.[A-Za-z0-9]{2,5}");

    final Context ctx;
    final File nativeDir, home, pythonDir, ytdlp, outDir, cacheDir;
    final Map<String, Process> running = new ConcurrentHashMap<>();

    YtDlp(Context ctx) {
        this.ctx = ctx;
        nativeDir = new File(ctx.getApplicationInfo().nativeLibraryDir);
        home = new File(ctx.getNoBackupFilesDir(), "ytdlp");
        pythonDir = new File(home, "python");
        ytdlp = new File(home, "yt-dlp");
        outDir = new File(ctx.getCacheDir(), "ytdlp-out");
        cacheDir = new File(ctx.getCacheDir(), "ytdlp-cache");
    }

    File python() { return new File(nativeDir, "libpython.so"); }
    File quickjs() { return new File(nativeDir, "libqjs.so"); }
    File pythonZip() { return new File(nativeDir, "libpython.zip.so"); }

    /** Whether this APK was built with yt-dlp for this phone's processor. */
    boolean available() {
        return python().isFile() && pythonZip().isFile() && quickjs().isFile() && bundledVersion() != null;
    }

    String bundledVersion() {
        try (InputStream in = ctx.getAssets().open("ytdlp/version")) {
            return new String(readAll(in), StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            return null;
        }
    }

    String installedVersion() {
        return readText(new File(home, "yt-dlp.version")).trim();
    }

    /** The version that runs: the installed copy, else the one in the APK. */
    String version() {
        String installed = installedVersion();
        return installed.isEmpty() ? bundledVersion() : installed;
    }

    // ---- Install ------------------------------------------------------------

    /** Unpacks Python (again after an app update) and puts yt-dlp in place. */
    synchronized void install() throws IOException, Failure {
        if (!available()) throw new Failure("This copy of Stele was built without yt-dlp for this phone's processor (" + Build.SUPPORTED_ABIS[0] + ").");
        home.mkdirs();
        File zip = pythonZip();
        // Again after every app update, not only when the zip looks different.
        long updated = 0;
        try {
            updated = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).lastUpdateTime;
        } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {
            // Our own package; always there.
        }
        String want = zip.length() + ":" + zip.lastModified() + ":" + updated;
        File stamp = new File(home, "python.stamp");
        if (!want.equals(readText(stamp).trim()) || !new File(pythonDir, "usr/lib").isDirectory()) {
            deleteTree(pythonDir);
            unpack(zip, pythonDir);
            writeText(stamp, want);
        }
        String bundled = bundledVersion();
        String installed = installedVersion();
        if (!ytdlp.isFile() || installed.isEmpty() || compareVersions(bundled, installed) > 0) {
            File temp = new File(home, "yt-dlp.tmp");
            try (InputStream in = ctx.getAssets().open("ytdlp/yt-dlp"); OutputStream out = new FileOutputStream(temp)) {
                copy(in, out);
            }
            if (!temp.renameTo(ytdlp)) throw new IOException("Couldn't put yt-dlp in place.");
            writeText(new File(home, "yt-dlp.version"), bundled);
        }
    }

    static void unpack(File zipFile, File dest) throws IOException {
        Map<String, Integer> modes = unixModes(zipFile);
        Path root = dest.toPath().toAbsolutePath().normalize();
        dest.mkdirs();
        try (ZipFile zip = new ZipFile(zipFile)) {
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                Path target = root.resolve(entry.getName()).normalize();
                if (!target.startsWith(root)) throw new IOException("A file in Python's zip points outside it: " + entry.getName());
                File file = target.toFile();
                if (entry.isDirectory()) { file.mkdirs(); continue; }
                file.getParentFile().mkdirs();
                Integer mode = modes.get(entry.getName());
                if (mode != null && (mode & 0170000) == 0120000) {
                    String link;
                    try (InputStream in = zip.getInputStream(entry)) { link = new String(readAll(in), StandardCharsets.UTF_8); }
                    if (!target.getParent().resolve(link).normalize().startsWith(root)) {
                        throw new IOException("A link in Python's zip points outside it: " + entry.getName());
                    }
                    file.delete();
                    try {
                        Os.symlink(link, file.getPath());
                    } catch (ErrnoException e) {
                        throw new IOException("Couldn't make " + entry.getName() + ": " + e.getMessage());
                    }
                    continue;
                }
                try (InputStream in = zip.getInputStream(entry); OutputStream out = new FileOutputStream(file)) {
                    copy(in, out);
                }
            }
        }
    }

    /** name -> Unix mode, for entries made on Unix: the top half of "external attributes". */
    static Map<String, Integer> unixModes(File zip) throws IOException {
        try (RandomAccessFile raf = new RandomAccessFile(zip, "r")) {
            long len = raf.length();
            int tail = (int) Math.min(len, 65557);
            byte[] b = new byte[tail];
            raf.seek(len - tail);
            raf.readFully(b);
            int eocd = -1;
            for (int i = tail - 22; i >= 0; i--) {
                if (le32(b, i) == 0x06054b50L) { eocd = i; break; }
            }
            if (eocd < 0) throw new IOException("Python's zip is damaged (no directory).");
            int count = le16(b, eocd + 10);
            long size = le32(b, eocd + 12);
            long offset = le32(b, eocd + 16);
            byte[] cd = new byte[(int) size];
            raf.seek(offset);
            raf.readFully(cd);
            Map<String, Integer> modes = new HashMap<>();
            int at = 0;
            for (int n = 0; n < count; n++) {
                if (le32(cd, at) != 0x02014b50L) throw new IOException("Python's zip is damaged (bad entry).");
                int madeBy = le16(cd, at + 4) >> 8;
                int nameLen = le16(cd, at + 28), extraLen = le16(cd, at + 30), commentLen = le16(cd, at + 32);
                long external = le32(cd, at + 38);
                String name = new String(cd, at + 46, nameLen, StandardCharsets.UTF_8);
                if (madeBy == 3) modes.put(name, (int) (external >>> 16));
                at += 46 + nameLen + extraLen + commentLen;
            }
            return modes;
        }
    }

    // ---- Running ------------------------------------------------------------

    /** Python with `args` after it, lines of output to `out`; the exit code. */
    int python(String job, List<String> args, Lines out) throws IOException, InterruptedException {
        List<String> cmd = new ArrayList<>();
        cmd.add(python().getPath());
        cmd.addAll(args);
        ProcessBuilder pb = new ProcessBuilder(cmd).directory(home).redirectErrorStream(true);
        Map<String, String> env = pb.environment();
        String usr = new File(pythonDir, "usr").getPath();
        env.put("PYTHONHOME", usr);
        env.put("LD_LIBRARY_PATH", usr + "/lib:" + nativeDir.getPath());
        env.put("SSL_CERT_FILE", usr + "/etc/tls/cert.pem");
        env.put("HOME", home.getPath());
        // Python's tempfile (QuickJS's scripts go there) has no /tmp on Android.
        env.put("TMPDIR", ctx.getCacheDir().getPath());
        env.put("PYTHONUNBUFFERED", "1");
        env.put("PYTHONIOENCODING", "utf-8");
        env.put("LANG", "C.UTF-8");
        Process p = pb.start();
        if (job != null) running.put(job, p);
        try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) out.line(line);
            return p.waitFor();
        } finally {
            if (job != null) running.remove(job);
        }
    }

    List<String> ytdlpArgs(String... rest) {
        List<String> args = new ArrayList<>();
        args.add(ytdlp.getPath());
        args.addAll(Arrays.asList("--ignore-config", "--no-color",
                "--js-runtimes", "quickjs:" + quickjs().getPath(),
                "--cache-dir", cacheDir.getPath()));
        args.addAll(Arrays.asList(rest));
        return args;
    }

    void cancel(String job) {
        Process p = running.get(job);
        if (p != null) p.destroy();
    }

    static boolean isLink(String url) {
        return url != null && url.length() < 2000 && url.matches("(?i)https?://[^\\s]+");
    }

    /**
     * Downloads `url` into the cache as JOB.ext. -> { file, title, duration, size }.
     * The page fetches it from /__ytdlp/<file> (MainActivity) and then forgets it.
     */
    JSONObject download(String job, String url, Progress progress) throws Exception {
        if (!JOB.matcher(job).matches()) throw new Failure("Bad job id.");
        if (!isLink(url)) throw new Failure("Paste a video link.");
        install();
        outDir.mkdirs();
        forget(job);
        String[] title = {""}, duration = {""}, path = {""};
        ArrayDeque<String> tail = new ArrayDeque<>();
        String[] error = {""};
        int code = python(job, ytdlpArgs(
                "--no-playlist", "--no-part", "--no-mtime", "--newline", "--restrict-filenames",
                "-f", FORMAT,
                "-o", new File(outDir, job + ".%(ext)s").getPath(),
                "--print", "before_dl:@@T %(title)s",
                "--print", "before_dl:@@D %(duration)s",
                "--print", "after_move:@@F %(filepath)s",
                "--no-simulate",
                // --print makes yt-dlp quiet, which hides progress too.
                "--progress",
                "--progress-template", "download:@@P %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s",
                // Everything after this is the link, never an option.
                "--", url), line -> {
            if (line.startsWith("@@T ")) title[0] = line.substring(4);
            else if (line.startsWith("@@D ")) duration[0] = line.substring(4);
            else if (line.startsWith("@@F ")) path[0] = line.substring(4);
            else if (line.startsWith("@@P ")) {
                String[] parts = line.substring(4).trim().split("\\s+");
                progress.update(parseLong(parts[0]), parts.length > 1 ? parseLong(parts[1]) : 0);
            } else {
                if (line.startsWith("ERROR:")) error[0] = line.substring(6).trim();
                tail.addLast(line);
                if (tail.size() > 40) tail.removeFirst();
            }
        });
        if (code != 0 || path[0].isEmpty()) {
            throw new Failure(error[0].isEmpty() ? "yt-dlp stopped (" + code + "): " + String.join(" | ", lastLines(tail, 3)) : readableError(error[0]));
        }
        File file = new File(path[0]);
        if (!file.isFile() || !file.getParentFile().getCanonicalPath().equals(outDir.getCanonicalPath())) {
            throw new Failure("yt-dlp saved the video somewhere unexpected.");
        }
        JSONObject result = new JSONObject();
        result.put("file", file.getName());
        result.put("title", title[0]);
        double d = parseDouble(duration[0]);
        if (d > 0) result.put("duration", d);
        result.put("size", file.length());
        return result;
    }

    /** The downloaded file of `job`, if any, for MainActivity to serve. */
    File output(String name) {
        if (name == null || !OUT_NAME.matcher(name).matches()) return null;
        File f = new File(outDir, name);
        return f.isFile() ? f : null;
    }

    void forget(String job) {
        File[] files = outDir.listFiles();
        if (files == null) return;
        for (File f : files) if (f.getName().startsWith(job + ".")) f.delete();
    }

    /** "Sign in to confirm you’re not a bot" and the like, said plainly. */
    static String readableError(String error) {
        String e = error.replaceFirst("^\\[[^]]+\\] [^:]+: ", "");
        if (e.contains("not a bot")) return "YouTube wants this phone to sign in before it allows downloads (it does this to some networks now and then). Try again later, or on another network.";
        if (e.contains("Private video")) return "That video is private.";
        if (e.contains("Unsupported URL")) return "yt-dlp doesn't know that site.";
        if (e.contains("Unable to download webpage") || e.contains("Failed to resolve") || e.contains("Network is unreachable")) return "Couldn't reach the site. Is the phone online?";
        return e;
    }

    // ---- Updating -----------------------------------------------------------

    /** Fetches the newest nightly, keeps it only if it runs. -> { before, after, updated } */
    synchronized JSONObject update(String job) throws Exception {
        install();
        String before = version();
        File temp = new File(home, "yt-dlp.new");
        HttpURLConnection c = (HttpURLConnection) new URL(UPDATE_URL).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(true);
        if (c.getResponseCode() != 200) throw new Failure("GitHub answered " + c.getResponseCode() + " for the newest yt-dlp.");
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(temp)) {
            copy(in, out);
        } finally {
            c.disconnect();
        }
        byte[] head = new byte[2];
        try (InputStream in = new java.io.FileInputStream(temp)) {
            if (in.read(head) != 2 || head[0] != '#' || head[1] != '!') throw new Failure("That download isn't yt-dlp.");
        }
        StringBuilder said = new StringBuilder();
        List<String> args = new ArrayList<>();
        args.add(temp.getPath());
        args.add("--version");
        int code = python(job, args, line -> said.append(line.trim()));
        String after = said.toString();
        if (code != 0 || !after.matches("\\d{4}\\.\\d{2}\\.\\d{2}(\\.\\d+)?")) {
            temp.delete();
            throw new Failure("The new yt-dlp didn't start, so the old one stays: " + after);
        }
        boolean updated = compareVersions(after, before) > 0;
        if (updated) {
            if (!temp.renameTo(ytdlp)) throw new Failure("Couldn't put the new yt-dlp in place.");
            writeText(new File(home, "yt-dlp.version"), after);
        } else {
            temp.delete();
        }
        JSONObject r = new JSONObject();
        r.put("before", before);
        r.put("after", updated ? after : before);
        r.put("updated", updated);
        return r;
    }

    // ---- Diagnosis ----------------------------------------------------------

    interface Steps { void step(JSONObject step); }

    /**
     * Each link in the chain, in order, stopping at the first that fails:
     * what the APK carries, Python unpacked, Python runs (with SSL), yt-dlp
     * and its JavaScript runtime, the internet, and YouTube itself.
     * Every step is passed to `steps` as it finishes; the whole list returned.
     */
    JSONArray diagnose(String job, Steps steps) {
        JSONArray all = new JSONArray();
        boolean[] ok = {true};
        Check run = (name, body) -> {
            JSONObject s = new JSONObject();
            long start = System.currentTimeMillis();
            try {
                s.put("name", name);
                if (!ok[0]) {
                    s.put("status", "skipped");
                } else {
                    try {
                        s.put("detail", body.call());
                        s.put("status", "ok");
                    } catch (Exception e) {
                        ok[0] = false;
                        s.put("status", "failed");
                        s.put("detail", e.getMessage() == null ? e.toString() : e.getMessage());
                    }
                }
                s.put("ms", System.currentTimeMillis() - start);
            } catch (JSONException ignored) {
                // Only put() with a null name throws; names are literals.
            }
            all.put(s);
            steps.step(s);
        };

        run.check("This phone", () -> {
            if (!available()) throw new Failure("This build has no yt-dlp for " + Build.SUPPORTED_ABIS[0] + ".");
            return Build.SUPPORTED_ABIS[0] + ", Android " + Build.VERSION.RELEASE + "; Python " + (pythonZip().length() >> 20) + " MB in the app";
        });
        run.check("Python unpacked", () -> {
            install();
            return pythonDir.getPath();
        });
        run.check("Python runs", () -> {
            StringBuilder out = new StringBuilder();
            int code = python(job, Arrays.asList("-c", "import sys, ssl, zlib, sqlite3; print(sys.version.split()[0], ssl.OPENSSL_VERSION)"),
                    line -> out.append(line).append('\n'));
            if (code != 0) throw new Failure(out.toString().trim());
            return out.toString().trim();
        });
        run.check("yt-dlp", () -> {
            StringBuilder out = new StringBuilder();
            String[] js = {""};
            python(job, ytdlpArgs("-v", "--simulate"), line -> {
                out.append(line).append('\n');
                if (line.contains("JS runtimes:")) js[0] = line.substring(line.indexOf("JS runtimes:") + 12).trim();
            });
            if (!out.toString().contains("yt-dlp version")) throw new Failure(lastLines(out.toString(), 3));
            if (js[0].isEmpty() || js[0].equals("none")) throw new Failure("yt-dlp " + version() + " runs, but can't use QuickJS, so YouTube won't work.");
            return version() + " with " + js[0];
        });
        run.check("Internet", () -> {
            HttpURLConnection c = (HttpURLConnection) new URL("https://www.youtube.com/generate_204").openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            try {
                int status = c.getResponseCode();
                if (status >= 400) throw new Failure("YouTube answered " + status + ".");
                return "YouTube answers (" + status + ")";
            } catch (IOException e) {
                throw new Failure("Couldn't reach YouTube: " + e.getMessage());
            } finally {
                c.disconnect();
            }
        });
        run.check("YouTube", () -> {
            StringBuilder out = new StringBuilder();
            String[] got = {"", ""};
            int code = python(job, ytdlpArgs("--simulate", "-f", FORMAT, "--print", "@@ %(format_id)s %(title)s", "--", TEST_URL), line -> {
                if (line.startsWith("@@ ")) {
                    String[] p = line.substring(3).split(" ", 2);
                    got[0] = p[0];
                    got[1] = p.length > 1 ? p[1] : "";
                } else {
                    out.append(line).append('\n');
                }
            });
            if (code != 0 || got[0].isEmpty()) {
                String err = out.toString();
                int at = err.lastIndexOf("ERROR:");
                throw new Failure(at >= 0 ? readableError(err.substring(at + 6).trim()) : lastLines(err, 3));
            }
            return "read “" + got[1] + "”, format " + got[0];
        });
        return all;
    }

    interface Check { void check(String name, Body body); }
    interface Body { String call() throws Exception; }

    // ---- Small helpers ------------------------------------------------------

    static int compareVersions(String a, String b) {
        if (a == null) return b == null ? 0 : -1;
        if (b == null) return 1;
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long p = i < x.length ? parseLong(x[i]) : 0, q = i < y.length ? parseLong(y[i]) : 0;
            if (p != q) return p < q ? -1 : 1;
        }
        return 0;
    }

    static long parseLong(String s) {
        try { return Long.parseLong(s.trim()); } catch (RuntimeException e) { return 0; }
    }

    static double parseDouble(String s) {
        try { return Double.parseDouble(s.trim()); } catch (RuntimeException e) { return 0; }
    }

    static List<String> lastLines(ArrayDeque<String> lines, int n) {
        List<String> all = new ArrayList<>(lines);
        return all.subList(Math.max(0, all.size() - n), all.size());
    }

    static String lastLines(String text, int n) {
        String[] lines = text.trim().split("\n");
        return String.join(" | ", Arrays.asList(lines).subList(Math.max(0, lines.length - n), lines.length));
    }

    static long le32(byte[] b, int i) {
        return (b[i] & 0xffL) | (b[i + 1] & 0xffL) << 8 | (b[i + 2] & 0xffL) << 16 | (b[i + 3] & 0xffL) << 24;
    }

    static int le16(byte[] b, int i) {
        return (b[i] & 0xff) | (b[i + 1] & 0xff) << 8;
    }

    static byte[] readAll(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        copy(in, out);
        return out.toByteArray();
    }

    static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    static String readText(File f) {
        try (InputStream in = new java.io.FileInputStream(f)) {
            return new String(readAll(in), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    static void writeText(File f, String text) throws IOException {
        try (OutputStream out = new FileOutputStream(f)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    static void deleteTree(File f) {
        if (!f.exists() && !isLink(f)) return;
        if (f.isDirectory() && !isLink(f)) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteTree(k);
        }
        f.delete();
    }

    static boolean isLink(File f) {
        return java.nio.file.Files.isSymbolicLink(f.toPath());
    }
}
