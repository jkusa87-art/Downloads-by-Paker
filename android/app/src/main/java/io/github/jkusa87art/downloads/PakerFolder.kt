package io.github.jkusa87art.downloads

import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import java.io.OutputStream

/**
 * Folder zapisu wspólny dla programów Paker: domyślnie Pobrane/Paker/<nazwa programu>, do zmiany w oknie ustawień.
 * Plik wspólny (wspolne/zapis/PakerFolder.kt): zmieniamy go tam, a w programie tylko pakiet i nazwy.
 */
object PakerFolder {
    private const val PL = "Pobieranie i Torrent"
    private const val EN = "Downloader and Torrent"
    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences("paker-folder", Context.MODE_PRIVATE)

    /** Nazwa folderu zostaje na stałe, także po zmianie języka programu. */
    private fun name(c: Context): String {
        prefs(c).getString("name", null)?.let { if (it == PL || it == EN) return it }
        val n = if (android.content.res.Resources.getSystem().configuration.locales[0].language == "pl") PL else EN
        prefs(c).edit().putString("name", n).apply(); return n
    }
    /** Pobrane/Paker/<nazwa> – do RELATIVE_PATH i setDestinationInExternalPublicDir. */
    fun sub(c: Context): String = "Paker/" + name(c)
    fun relative(c: Context): String = Environment.DIRECTORY_DOWNLOADS + "/" + sub(c)

    /** Folder wybrany przez użytkownika albo null (domyślny). Bez prawa do zapisu wraca do domyślnego. */
    fun chosen(c: Context): Uri? {
        val u = prefs(c).getString("tree", null)?.let { Uri.parse(it) } ?: return null
        return if (c.contentResolver.persistedUriPermissions.any { it.uri == u && it.isWritePermission }) u else null
    }
    fun choose(c: Context, u: Uri?) {
        val old = chosen(c)
        if (u != null) c.contentResolver.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        prefs(c).edit().putString("tree", u?.toString()).apply()
        if (old != null && old != u) try { c.contentResolver.releasePersistableUriPermission(old, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (e: Exception) { /* już zwolnione */ }
    }
    fun label(c: Context): String {
        val u = chosen(c) ?: return relative(c)
        return DocumentsContract.getTreeDocumentId(u).substringAfter(':').ifEmpty { DocumentsContract.getTreeDocumentId(u) }
    }

    /** Pliki z wybranego folderu (dla domyślnego wystarczy MediaStore): adres, nazwa, rozmiar, czas w ms. */
    class Entry(val uri: Uri, val name: String, val size: Long, val time: Long)
    fun list(c: Context): List<Entry> {
        val tree = chosen(c) ?: return emptyList(); val out = ArrayList<Entry>()
        try {
            c.contentResolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)),
                arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED), null, null, null)?.use {
                while (it.moveToNext()) out.add(Entry(DocumentsContract.buildDocumentUriUsingTree(tree, it.getString(0)), it.getString(1) ?: "", it.getLong(2), it.getLong(3)))
            }
        } catch (e: Exception) { /* folder usunięto albo odłączono kartę */ }
        return out
    }

    /** Zapisuje plik w folderze zapisu i zwraca jego adres; null = nie udało się (Android 7–9 bez wybranego folderu też zwraca null). */
    fun save(c: Context, file: String, mime: String, write: (OutputStream) -> Unit): Uri? {
        val r = c.contentResolver; val tree = chosen(c)
        if (tree != null) try {
            val u = DocumentsContract.createDocument(r, DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)), mime, file)
            if (u != null) {
                try { (r.openOutputStream(u) ?: error("brak strumienia")).use(write); return u } catch (e: Exception) { try { DocumentsContract.deleteDocument(r, u) } catch (x: Exception) { /* zostaje pusty plik */ }; throw e }
            }
        } catch (e: Exception) { /* folder usunięto albo odłączono kartę: zapis w domyślnym */ }
        if (Build.VERSION.SDK_INT < 29) return null
        val u = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, file); put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, relative(c)); put(MediaStore.MediaColumns.IS_PENDING, 1)
        }) ?: return null
        return try {
            (r.openOutputStream(u) ?: error("brak strumienia")).use(write)
            r.update(u, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null); u
        } catch (e: Exception) { r.delete(u, null, null); null }
    }

    /** Most dla okna ustawień: web.addJavascriptInterface(PakerFolder.Js(this), "PakerFolderAndroid") */
    class Js(private val a: Activity) {
        @JavascriptInterface fun dir(): String = label(a)
        @JavascriptInterface fun standard(): Boolean = chosen(a) == null
        @JavascriptInterface fun reset() { choose(a, null) }
        @JavascriptInterface fun pick() { a.runOnUiThread { try { a.startActivity(Intent(a, PakerFolderActivity::class.java)) } catch (e: Exception) { /* brak okna wyboru */ } } }
    }
}

/** Niewidoczne okno, które otwiera systemowy wybór folderu. */
class PakerFolderActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        if (b == null) try { @Suppress("DEPRECATION") startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), 1) }
        catch (e: Exception) { finish() }
    }
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(q: Int, r: Int, d: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(q, r, d)
        val u = d?.data
        if (r == RESULT_OK && u != null) try { PakerFolder.choose(this, u) } catch (e: Exception) { /* folder tylko do odczytu */ }
        finish()
    }
}
