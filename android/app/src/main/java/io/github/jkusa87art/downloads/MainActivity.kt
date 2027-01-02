package io.github.jkusa87art.downloads

import android.app.Activity
import android.Manifest
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.JsPromptResult
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.Locale

/** Downloads by Paker — interfejs to wspólny kod z folderu shared/ (WebView). */
class MainActivity : Activity() {

    private lateinit var web: WebView
    // napisy w języku wybranym w interfejsie (do tego czasu: systemowym)
    private var texts: Context? = null
    private var fileCb: ValueCallback<Array<Uri>>? = null

    private companion object {
        private var goneAt = -60_000L
        const val REQ_FILE = 12
        const val REQ_TORRENT = 13
        const val REQ_STORAGE = 14
        const val REQ_NOTIFY = 15
        const val MAX_TORRENT = 32 * 1024 * 1024
        const val HOST = "appassets.androidplatform.net"
        const val APP_URL = "https://$HOST/assets/index.html"
        const val MAX_BASE64 = 45 * 1024 * 1024
        val ALLOWED_HOSTS = setOf<String>()
        val NAME_RE = Regex("[\\p{L}\\p{N}_ ().-]{1,100}\\.[A-Za-z0-9]{1,8}")
        val BAD_EXT = Regex(".*\\.(exe|bat|cmd|com|msi|scr|ps1|vbs|lnk|dll|reg|jar|pif|hta|cpl|apk)", RegexOption.IGNORE_CASE)
        val MIME_RE = Regex("(text/plain)")
    }

    private fun localOrigin(u: Uri) = u.scheme == "https" && u.host == HOST && u.userInfo == null && (u.port == -1 || u.port == 443)
    private fun allowedNet(u: Uri) = u.scheme == "https" && u.host != null && u.host in ALLOWED_HOSTS && u.userInfo == null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor("#0B101B")
        window.navigationBarColor = Color.parseColor("#0B101B")

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0B101B"))
        setContentView(PakerEdge.wrap(this, web))

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        web.webViewClient = object : WebViewClient() {
            /* Gdy systemowi zabraknie pamięci, zamyka proces strony. Bez tej obsługi Android zamykał wtedy cały program, razem z trwającym pobieraniem. */
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                android.util.Log.w("PakerDownloads", "WebView renderer gone, crash=" + detail.didCrash())
                (view.parent as? android.view.ViewGroup)?.removeView(view)
                gone = true; if (shown) window.decorView.post { revive() }
                return true
            }
            // pliki programu + (tylko jeśli program tego wymaga) wskazane serwery; reszta jest blokowana
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (localOrigin(request.url) && request.url.path?.startsWith("/assets/") == true) loader.shouldInterceptRequest(request.url)
                else if (allowedNet(request.url)) null
                else WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", emptyMap(), null)

            // wszystko spoza aplikacji blokujemy (linki otwiera most openUrl)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.toString() != APP_URL &&
                    !(!request.isForMainFrame && request.url.scheme == "https" && request.url.host == "pakersoft.com") // instrukcja w ramce
        }

        web.webChromeClient = object : WebChromeClient() {
            // bez domyślnego szarego obrazka ze strzałką w pustym filmie
            override fun getDefaultVideoPoster(): android.graphics.Bitmap = android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888)
            override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
                if (url != APP_URL) { result.cancel(); return true }
                AlertDialog.Builder(this@MainActivity).setMessage(message)
                    .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
                    .setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }.show()
                return true
            }

            override fun onJsPrompt(view: WebView, url: String, message: String, defaultValue: String?, result: JsPromptResult): Boolean {
                if (url != APP_URL) { result.cancel(); return true }
                val input = EditText(this@MainActivity)
                input.setText(defaultValue ?: "")
                AlertDialog.Builder(this@MainActivity).setMessage(message).setView(input)
                    .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm(input.text.toString()) }
                    .setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }.show()
                return true
            }

            override fun onShowFileChooser(
                webView: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams,
            ): Boolean {
                fileCb?.onReceiveValue(null)
                fileCb = callback
                return try {
                    startActivityForResult(params.createIntent(), REQ_FILE)
                    true
                } catch (e: Exception) {
                    fileCb = null
                    false
                }
            }
        }

        web.addJavascriptInterface(Bridge(), "PakerAndroid")
        web.loadUrl(APP_URL)
        if (savedInstanceState == null) incoming(intent)
    }

    private var gone = false
    /** Okno od nowa: od razu, gdy je widać, a w tle dopiero po powrocie. Usługa działa przez cały czas. */
    private fun revive() {
        if (!gone || isFinishing || isDestroyed) return
        gone = false; val now = android.os.SystemClock.elapsedRealtime(); val again = now - goneAt < 10_000; goneAt = now
        if (again) finish() else recreate() // pada raz za razem: nie kręcimy się w kółko
    }
    private var shown = false
    override fun onStart() { super.onStart(); shown = true; if (gone) window.decorView.post { revive() } }
    override fun onStop() { shown = false; super.onStop() }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        incoming(intent)
    }

    // ---------- torrenty z innych programów i z wyboru pliku ----------
    @Volatile private var storageWait: CountDownLatch? = null

    /** Android 7–10: zapis do Pobranych wymaga zgody. Wołane poza wątkiem okna (most strony), czeka na odpowiedź. */
    private fun storageOk(torrent: Boolean): Boolean {
        if (Build.VERSION.SDK_INT >= 30 || Build.VERSION.SDK_INT == 29 && !torrent) return true
        fun has() = checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        if (has()) return true
        val l = CountDownLatch(1)
        storageWait = l
        runOnUiThread { requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), REQ_STORAGE) }
        l.await(60, TimeUnit.SECONDS)
        return has()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_STORAGE) storageWait?.countDown()
    }

    /** Powiadomienie pokazuje postęp, gdy okno jest zamknięte; bez zgody torrenty i tak działają. */
    private fun askNotify() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            runOnUiThread { requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFY) }
    }

    private fun torrentError(code: String) = org.json.JSONObject().put("ok", false).put("error", code)

    private fun addMagnet(uri: String, ask: Boolean): org.json.JSONObject {
        if (!TorrentHub.supported) return torrentError("torrentlib")
        if (!storageOk(true)) return torrentError("disk")
        return try { TorrentHub.get(this).addMagnet(uri, ask).also { if (it.optBoolean("ok")) askNotify() } } catch (e: Throwable) { torrentError("torrentlib") }
    }

    private fun addTorrentUri(uri: Uri, ask: Boolean): org.json.JSONObject {
        if (!TorrentHub.supported) return torrentError("torrentlib")
        if (uri.scheme != "content") return torrentError("badtorrent")
        val data = try {
            contentResolver.openInputStream(uri)?.use { s ->
                val o = java.io.ByteArrayOutputStream(); val b = ByteArray(65536)
                while (o.size() <= MAX_TORRENT) { val n = s.read(b); if (n < 0) break; o.write(b, 0, n) }
                o.toByteArray()
            }
        } catch (e: Exception) { null }
        if (data == null || data.size > MAX_TORRENT) return torrentError("badtorrent")
        if (!storageOk(true)) return torrentError("disk")
        return try { TorrentHub.get(this).addFile(data, ask).also { if (it.optBoolean("ok")) askNotify() } } catch (e: Throwable) { torrentError("torrentlib") }
    }

    /** Wynik trafia do strony, gdy ta jest już wczytana. */
    private fun tell(res: List<org.json.JSONObject>, tries: Int = 40) {
        runOnUiThread {
            if (isDestroyed) return@runOnUiThread
            web.evaluateJavascript("window.pakerTorrent ? (window.pakerTorrent(" + org.json.JSONArray(res) + "), true) : false") { r ->
                if (r != "true" && tries > 0) web.postDelayed({ tell(res, tries - 1) }, 250)
            }
        }
    }

    private fun incoming(i: Intent?) {
        val uri = i?.data ?: return
        if (i.action != Intent.ACTION_VIEW || i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        Thread { tell(listOf(if (uri.scheme.equals("magnet", true)) addMagnet(uri.toString(), true) else addTorrentUri(uri, true))) }.start()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_FILE) {
            fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCb = null
        } else if (requestCode == REQ_TORRENT && resultCode == RESULT_OK && data != null) {
            val clip = data.clipData
            val uris = if (clip != null) (0 until minOf(clip.itemCount, 20)).mapNotNull { clip.getItemAt(it).uri } else listOfNotNull(data.data)
            Thread { tell(uris.map { addTorrentUri(it, false) }) }.start()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // „wstecz” nie zamyka od razu programu z niezapisaną pracą: przekazujemy je stronie
        web.evaluateJavascript("(window.pakerBack && window.pakerBack()) || false") { r ->
            if (r != "true") { @Suppress("DEPRECATION") super.onBackPressed() }
        }
    }

    override fun onPause() {
        web.evaluateJavascript("window.pakerPause && window.pakerPause()", null)
        super.onPause()
    }

    override fun onDestroy() {
        fileCb?.onReceiveValue(null)
        fileCb = null
        web.removeJavascriptInterface("PakerAndroid")
        web.destroy()
        super.onDestroy()
    }

    private fun tr(id: Int): String = (texts ?: this).getString(id)

    private fun toast(msg: String) = runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_SHORT).show() }

    private fun validExport(name: String, mime: String, b64: String): ByteArray {
        require(b64.length <= MAX_BASE64)
        require(NAME_RE.matches(name) && !BAD_EXT.matches(name) && !name.startsWith(".") && !name.endsWith("."))
        require(MIME_RE.matches(mime))
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        require(bytes.size <= 34 * 1024 * 1024)
        return bytes
    }

    private fun shareBytes(bytes: ByteArray, name: String, mime: String) {
        val dir = File(cacheDir, "share")
        dir.mkdirs()
        dir.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 86400000 }?.forEach { it.delete() }
        val f = File(dir, java.util.UUID.randomUUID().toString() + "-" + name)
        f.writeBytes(bytes)
        val uri = FileProvider.getUriForFile(this, "$packageName.files", f)
        val i = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = ClipData.newRawUri(name, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        runOnUiThread { startActivity(Intent.createChooser(i, tr(R.string.share_title))) }
    }

    /** Most JS → Android (wywoływany ze strony jako window.PakerAndroid). */
    inner class Bridge {
        @JavascriptInterface fun version(): String = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "" } catch (e: Exception) { "" }
        /** „Aktualizuj” przy nowej wersji: Menedżer aplikacji Paker instaluje sam; bez niego program otwiera plik z wydania. */
        @JavascriptInterface fun openManager(): Boolean {
            val p = "io.github.jkusa87art.pakermenedzer"; val i = packageManager.getLaunchIntentForPackage(p) ?: packageManager.getLeanbackLaunchIntentForPackage(p) ?: return false
            runOnUiThread { try { startActivity(i) } catch (e: android.content.ActivityNotFoundException) { } }; return true
        }
        @JavascriptInterface
        fun saveFile(b64: String, name: String, mime: String): Boolean {
            return try {
                val bytes = validExport(name, mime, b64)
                if (PakerFolder.save(this@MainActivity, name, mime) { it.write(bytes) } != null) toast(tr(R.string.saved).format(PakerFolder.label(this@MainActivity)))
                else if (Build.VERSION.SDK_INT >= 29) { toast(tr(R.string.save_failed)); return false }
                else {
                    // Android 7–9: bez uprawnień do pamięci – pokazujemy menu udostępniania (można zapisać na dysku)
                    shareBytes(bytes, name, mime)
                }
                true
            } catch (e: Exception) {
                toast(tr(R.string.save_failed))
                false
            }
        }

        @JavascriptInterface
        fun shareFile(b64: String, name: String, mime: String) {
            try {
                shareBytes(validExport(name, mime, b64), name, mime)
            } catch (e: Exception) {
                toast(tr(R.string.share_failed))
            }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            if (url.length > 8192 || url.any { it.isWhitespace() || it.isISOControl() || it == '\\' }) return
            val uri = Uri.parse(url)
            if (!(uri.scheme.equals("https", true) || uri.scheme.equals("http", true)) || uri.host.isNullOrEmpty() || uri.userInfo != null) return
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (e: ActivityNotFoundException) {
                    toast(tr(R.string.no_app))
                }
            }
        }

        @JavascriptInterface
        fun setLang(code: String) {
            val cfg = Configuration(resources.configuration)
            cfg.setLocale(Locale.forLanguageTag(code))
            texts = createConfigurationContext(cfg)
            TorrentHub.texts = applicationContext.createConfigurationContext(cfg)
        }

        @JavascriptInterface
        fun copyText(text: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Downloads by Paker", text))
            }
        }


        private fun dm(): android.app.DownloadManager = getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager

        @JavascriptInterface
        fun dlAdd(json: String): String {
            val out = org.json.JSONArray()
            try {
                val arr = org.json.JSONArray(json)
                for (i in 0 until Math.min(arr.length(), 200)) {
                    val o = org.json.JSONObject()
                    try {
                        val raw = arr.getString(i)
                        if (raw.startsWith("magnet:", true)) { out.put(addMagnet(raw, false)); continue }
                        val u = Uri.parse(raw)
                        val sc = u.scheme?.lowercase()
                        if ((sc != "http" && sc != "https") || u.host.isNullOrEmpty()) { o.put("ok", false); o.put("error", "badurl"); out.put(o); continue }
                        if (!storageOk(false)) { o.put("ok", false); o.put("error", "disk"); out.put(o); continue }
                        val name = android.webkit.URLUtil.guessFileName(u.toString(), null, null)
                        val r = android.app.DownloadManager.Request(u)
                        r.setTitle(name)
                        r.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, PakerFolder.sub(this@MainActivity) + "/" + name)
                        val id = dm().enqueue(r)
                        o.put("ok", true); o.put("id", "a" + id)
                    } catch (e: Exception) { o.put("ok", false); o.put("error", "badurl") }
                    out.put(o)
                }
            } catch (e: Exception) { }
            return out.toString()
        }

        @JavascriptInterface
        fun dlList(): String {
            val items = org.json.JSONArray()
            try {
                val c = dm().query(android.app.DownloadManager.Query())
                c.use {
                    var n = 0
                    while (it.moveToNext() && n < 300) {
                        n++
                        val st = it.getInt(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_STATUS))
                        val o = org.json.JSONObject()
                        o.put("id", "a" + it.getLong(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_ID)))
                        o.put("url", it.getString(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_URI)) ?: "")
                        var name = it.getString(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_TITLE)) ?: ""
                        if (name.isEmpty()) name = "download"
                        o.put("name", name)
                        o.put("size", Math.max(0L, it.getLong(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_TOTAL_SIZE_BYTES))))
                        o.put("got", Math.max(0L, it.getLong(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))))
                        o.put("added", it.getLong(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_LAST_MODIFIED_TIMESTAMP)))
                        o.put("speed", 0)
                        o.put("conns", 1)
                        val status = when (st) {
                            android.app.DownloadManager.STATUS_PENDING -> "queued"
                            android.app.DownloadManager.STATUS_RUNNING -> "downloading"
                            android.app.DownloadManager.STATUS_PAUSED -> "paused"
                            android.app.DownloadManager.STATUS_SUCCESSFUL -> "done"
                            else -> "error"
                        }
                        o.put("status", status)
                        if (status == "error") {
                            val reason = it.getInt(it.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_REASON))
                            o.put("error", if (reason in 400..599) "http" + reason else if (reason == android.app.DownloadManager.ERROR_INSUFFICIENT_SPACE || reason == android.app.DownloadManager.ERROR_FILE_ERROR || reason == android.app.DownloadManager.ERROR_DEVICE_NOT_FOUND) "disk" else if (reason == android.app.DownloadManager.ERROR_TOO_MANY_REDIRECTS) "redirect" else "net")
                        }
                        items.put(o)
                    }
                }
            } catch (e: Exception) { }
            val r = org.json.JSONObject()
            r.put("items", items)
            r.put("torrents", TorrentHub.supported)
            if (TorrentHub.supported) try {
                val t = TorrentHub.get(this@MainActivity); val l = t.list()
                for (n in 0 until l.length()) items.put(l.get(n))
                r.put("opts", t.opts())
            } catch (e: Throwable) { r.put("torrents", false) }
            return r.toString()
        }

        @JavascriptInterface
        fun dlCancel(id: String): Boolean {
            return try {
                if (!id.startsWith("a")) return false
                dm().remove(id.substring(1).toLong()) > 0
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun dlAct(id: String, a: String): Boolean = TorrentHub.supported && TorrentHub.get(this@MainActivity).act(id, a)

        @JavascriptInterface
        fun dlChoose(id: String, json: String): Boolean = try {
            val a = org.json.JSONArray(json)
            TorrentHub.supported && TorrentHub.get(this@MainActivity).choose(id, (0 until a.length()).map { a.getInt(it) })
        } catch (e: Exception) { false }

        @JavascriptInterface
        fun dlOpts(json: String) {
            if (!TorrentHub.supported || json.length > 1000) return
            TorrentHub.get(this@MainActivity).setOpts(json)
            TorrentHub.check(this@MainActivity)
        }

        @JavascriptInterface
        fun pickTorrent() = runOnUiThread {
            try {
                @Suppress("DEPRECATION")
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), REQ_TORRENT)
            } catch (e: ActivityNotFoundException) { toast(tr(R.string.no_app)) }
        }

        @JavascriptInterface
        fun pasteText(): String {
            var t = ""
            val l = CountDownLatch(1)
            runOnUiThread {
                try { t = (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip?.getItemAt(0)?.coerceToText(this@MainActivity)?.toString()?.take(65536) ?: "" } catch (e: Exception) { /* pusty schowek */ }
                l.countDown()
            }
            l.await(2, TimeUnit.SECONDS)
            return t
        }

        @JavascriptInterface
        fun dlOpenDir() {
            try {
                val i = Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(i)
            } catch (e: Exception) { }
        }

    }
}
