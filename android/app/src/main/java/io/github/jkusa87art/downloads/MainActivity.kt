package io.github.jkusa87art.downloads

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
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
import java.util.Locale

/** Downloads by Paker — interfejs to wspólny kod z folderu shared/ (WebView). */
class MainActivity : Activity() {

    private lateinit var web: WebView
    // napisy w języku wybranym w interfejsie (do tego czasu: systemowym)
    private var texts: Context? = null
    private var fileCb: ValueCallback<Array<Uri>>? = null

    private companion object {
        const val REQ_FILE = 12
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
        window.statusBarColor = Color.parseColor("#0F1420")
        window.navigationBarColor = Color.parseColor("#0F1420")

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0F1420"))
        setContentView(web)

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
            // pliki programu + (tylko jeśli program tego wymaga) wskazane serwery; reszta jest blokowana
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (localOrigin(request.url) && request.url.path?.startsWith("/assets/") == true) loader.shouldInterceptRequest(request.url)
                else if (allowedNet(request.url)) null
                else WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", emptyMap(), null)

            // wszystko spoza aplikacji blokujemy (linki otwiera most openUrl)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.toString() != APP_URL
        }

        web.webChromeClient = object : WebChromeClient() {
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
        @JavascriptInterface
        fun saveFile(b64: String, name: String, mime: String): Boolean {
            return try {
                val bytes = validExport(name, mime, b64)
                if (Build.VERSION.SDK_INT >= 29) {
                    val v = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                        put(MediaStore.MediaColumns.MIME_TYPE, mime)
                        put(MediaStore.MediaColumns.IS_PENDING, 1)
                        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Downloads by Paker")
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)
                    if (uri == null) { toast(tr(R.string.save_failed)); return false }
                    try {
                        val out = contentResolver.openOutputStream(uri) ?: error("No output stream")
                        out.use { it.write(bytes) }
                        contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                    } catch (e: Exception) { contentResolver.delete(uri, null, null); throw e }
                    toast(tr(R.string.saved))
                } else {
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
                        val u = Uri.parse(arr.getString(i))
                        val sc = u.scheme?.lowercase()
                        if ((sc != "http" && sc != "https") || u.host.isNullOrEmpty()) { o.put("ok", false); o.put("error", "badurl"); out.put(o); continue }
                        val name = android.webkit.URLUtil.guessFileName(u.toString(), null, null)
                        val r = android.app.DownloadManager.Request(u)
                        r.setTitle(name)
                        r.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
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
        fun dlOpenDir() {
            try {
                val i = Intent(android.app.DownloadManager.ACTION_VIEW_DOWNLOADS)
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(i)
            } catch (e: Exception) { }
        }

    }
}
