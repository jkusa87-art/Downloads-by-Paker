package io.github.jkusa87art.downloads

import org.json.JSONArray
import org.json.JSONObject
import org.libtorrent4j.AddTorrentParams
import org.libtorrent4j.AlertListener
import org.libtorrent4j.ErrorCode
import org.libtorrent4j.Priority
import org.libtorrent4j.SessionHandle
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.TcpEndpoint
import org.libtorrent4j.TorrentFlags
import org.libtorrent4j.TorrentHandle
import org.libtorrent4j.TorrentInfo
import org.libtorrent4j.Vectors
import org.libtorrent4j.alerts.Alert
import org.libtorrent4j.alerts.AlertType
import org.libtorrent4j.alerts.SaveResumeDataAlert
import org.libtorrent4j.alerts.TorrentAlert
import org.libtorrent4j.swig.libtorrent
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Torrenty na Androidzie: magnet i pliki .torrent, biblioteka libtorrent4j (MIT). Te same zasady co na komputerze:
 * najpierw sam opis (lista plików), użytkownik wybiera pliki, dopiero potem coś trafia do Pobranych.
 * Klasa nie zależy od Androida, dzięki czemu próby pobierają prawdziwy torrent na zwykłej Javie.
 */
class Torrents(
    private val stateDir: File,
    private val downloads: () -> File,
    private val network: Boolean = true, // false tylko w próbach: bez DHT i szukania w sieci
    private val finished: (List<File>) -> Unit = {},
    private val changed: () -> Unit = {},
) {
    /** Plik torrenta; [n] to jego numer w opisie (puste wypełniacze nowszych torrentów pomijamy). */
    class Entry(val name: String, val size: Long, val n: Int)
    class Item(val id: String) {
        var url = ""; var hash = ""; var name = "torrent"; var root = ""; var path = ""
        var size = 0L; var got = 0L; var status = "probing"; var error = ""
        var files: List<Entry> = emptyList(); var pick: List<Int> = emptyList()
        var added = 0L; var done = 0L; var ask = false
        @Volatile var speed = 0; @Volatile var up = 0; @Volatile var peers = 0
        @Volatile var handle: TorrentHandle? = null
        @Volatile var probe: Thread? = null
        val live get() = status == "probing" || status == "downloading"
    }

    private val lock = Any()
    private val items = LinkedHashMap<String, Item>()
    private var seq = 0
    private val stateFile = File(stateDir, "torrents.json")
    private val exec: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "torrenty").apply { isDaemon = true } }
    private var session: SessionManager? = null

    @Volatile var seed = false; private set
    @Volatile var upLimit = 262144; private set
    @Volatile var limit = 0; private set
    @Volatile var wifiOnly = true; private set
    /** Bez połączenia (albo bez Wi-Fi, gdy tak ustawiono) torrenty czekają. */
    @Volatile private var netOk = true

    init {
        stateDir.mkdirs()
        load()
        exec.scheduleWithFixedDelay({ try { tick() } catch (e: Throwable) { /* następny obrót */ } }, 1, 1, TimeUnit.SECONDS)
    }

    private fun desc(i: Item) = File(File(stateDir, "torrents").apply { mkdirs() }, i.id + ".torrent")
    private fun run(f: () -> Unit) { if (!exec.isShutdown) exec.execute { try { f() } catch (e: Throwable) { /* pojedynczy błąd nie zamyka programu */ } } }

    // ---------- stan ----------
    private fun load() {
        val d = try { JSONObject(stateFile.readText()) } catch (e: Exception) { return }
        d.optJSONObject("opts")?.let { readOpts(it) }
        val a = d.optJSONArray("items") ?: return
        for (n in 0 until a.length()) {
            val o = a.optJSONObject(n) ?: continue
            val id = o.optString("id"); if (!Regex("t\\d+").matches(id)) continue
            val i = Item(id)
            i.url = o.optString("url"); i.hash = o.optString("hash"); i.name = o.optString("name", "torrent"); i.root = o.optString("root"); i.path = o.optString("path")
            i.size = o.optLong("size"); i.got = o.optLong("got"); i.status = o.optString("status"); i.error = o.optString("error"); i.added = o.optLong("added"); i.done = o.optLong("done"); i.ask = o.optBoolean("ask")
            val f = o.optJSONArray("files") ?: JSONArray()
            i.files = (0 until f.length()).map { f.getJSONObject(it).let { x -> Entry(x.getString("name"), x.getLong("size"), x.getInt("n")) } }
            val p = o.optJSONArray("pick") ?: JSONArray()
            i.pick = (0 until p.length()).map { p.getInt(it) }.filter { it in i.files.indices }
            if (i.status !in listOf("done", "error", "choose")) i.status = "paused"
            items[id] = i
            seq = maxOf(seq, id.substring(1).toInt() + 1)
        }
    }

    private fun save() = synchronized(lock) {
        val a = JSONArray()
        for (i in items.values) a.put(
            JSONObject().put("id", i.id).put("url", i.url).put("hash", i.hash).put("name", i.name).put("root", i.root).put("path", i.path)
                .put("size", i.size).put("got", i.got).put("status", i.status).put("error", i.error).put("added", i.added).put("done", i.done).put("ask", i.ask)
                .put("files", JSONArray().also { f -> i.files.forEach { x -> f.put(JSONObject().put("name", x.name).put("size", x.size).put("n", x.n)) } })
                .put("pick", JSONArray().also { p -> i.pick.forEach { x -> p.put(x) } }),
        )
        val o = JSONObject().put("seed", seed).put("upLimit", upLimit).put("limit", limit).put("wifiOnly", wifiOnly)
        try {
            val t = File(stateDir, "torrents.json.tmp")
            t.writeText(JSONObject().put("opts", o).put("items", a).toString())
            t.renameTo(stateFile)
        } catch (e: Exception) { /* zapiszemy przy następnej zmianie */ }
        Unit
    }

    private fun readOpts(o: JSONObject) {
        fun num(k: String, d: Int) = o.optLong(k, d.toLong()).let { if (it in 0..1_000_000_000L) it.toInt() else d }
        upLimit = num("upLimit", upLimit); limit = num("limit", limit)
        seed = o.optBoolean("seed", seed); wifiOnly = o.optBoolean("wifiOnly", wifiOnly)
    }

    fun setOpts(json: String) {
        try { readOpts(JSONObject(json)) } catch (e: Exception) { return }
        save()
        run {
            session?.let { it.downloadRateLimit(limit); it.uploadRateLimit(upLimit) }
            if (!seed) synchronized(lock) { items.values.filter { it.status == "done" && it.handle != null } }.forEach { drop(it) }
        }
    }
    fun opts(): JSONObject = JSONObject().put("seed", seed).put("upLimit", upLimit).put("limit", limit).put("wifiOnly", wifiOnly)

    fun list(): JSONArray = synchronized(lock) {
        val a = JSONArray()
        for (i in items.values) {
            val o = JSONObject().put("id", i.id).put("kind", "torrent").put("url", i.url).put("name", i.name).put("size", i.size).put("got", i.got)
                .put("status", i.status).put("error", i.error).put("speed", i.speed).put("up", i.up).put("peers", i.peers).put("conns", 1)
                .put("seeding", i.status == "done" && i.handle != null).put("added", i.added).put("wait", !netOk && i.live)
            if (i.status == "choose") o.put("files", JSONArray().also { f -> i.files.forEach { x -> f.put(JSONObject().put("name", x.name).put("size", x.size)) } })
            a.put(o)
        }
        a
    }

    /** Ile torrentów pracuje (pobieranie, szukanie opisu, udostępnianie) i ich łączna prędkość. */
    fun activity(): Pair<Int, Int> = synchronized(lock) { val l = items.values.filter { it.live || it.handle != null && it.status == "done" }; l.size to l.sumOf { it.speed } }

    fun setNetwork(ok: Boolean) {
        if (netOk == ok) return
        netOk = ok
        run { synchronized(lock) { items.values.toList() }.forEach { i -> i.handle?.let { h -> if (h.isValid) { if (ok) play(h) else hold(h) } } } }
        changed()
    }
    private fun hold(h: TorrentHandle) { h.unsetFlags(TorrentFlags.AUTO_MANAGED); h.pause() }
    private fun play(h: TorrentHandle) { h.setFlags(TorrentFlags.AUTO_MANAGED); h.resume() }

    // ---------- sesja ----------
    private fun session(): SessionManager = synchronized(lock) {
        session?.let { return it }
        val p = SettingsPack()
        p.isEnableDht = network
        p.isEnableLsd = false // nie rozgłaszamy się w sieci lokalnej
        p.listenInterfaces(if (network) "0.0.0.0:0,[::]:0" else "127.0.0.1:0")
        p.activeDownloads(8); p.activeSeeds(8); p.activeLimit(20); p.connectionsLimit(120)
        p.maxMetadataSize = 16 * 1024 * 1024
        p.downloadRateLimit(limit); p.uploadRateLimit(upLimit)
        val s = SessionManager()
        s.start(SessionParams(p).also { it.setPosixDiskIO() }) // zwykły zapis: mapowanie plików w pamięci zawodzi na części telefonów
        session = s
        s
    }

    // ---------- krok 1: opis ----------
    private val magnetRe = Regex("[?&]xt=urn:btih:([0-9a-fA-F]{40}|[A-Za-z2-7]{32})(?=&|$)")
    private fun result(id: String?, error: String? = null) = JSONObject().put("ok", id != null).also { if (id != null) it.put("id", id) else it.put("error", error) }

    /** [ask]: adres przyszedł z innego programu, więc nawet przy jednym pliku najpierw pytamy. */
    fun addMagnet(uri: String, ask: Boolean = false): JSONObject {
        val m = magnetRe.find(uri)
        if (uri.length > 16384 || !uri.startsWith("magnet:?", true) || uri.any { it.isISOControl() || it.isWhitespace() } || m == null) return result(null, "badurl")
        val hash = m.groupValues[1].lowercase()
        val i = synchronized(lock) {
            if (items.values.any { it.hash == hash && it.status != "done" && it.status != "error" }) return result(null, "dup")
            fresh().also { it.url = uri; it.hash = hash; it.ask = ask; it.name = magnetName(uri) }
        }
        save(); probe(i); changed()
        return result(i.id)
    }

    fun addFile(data: ByteArray, ask: Boolean = false): JSONObject {
        val ti = try { require(data.size in 21..(32 * 1024 * 1024)); info(parse(data)) } catch (e: Throwable) { return result(null, "badtorrent") }
        val i = synchronized(lock) {
            val h = ti.infoHash().toHex()
            if (items.values.any { it.hash == h && it.status != "done" && it.status != "error" }) return result(null, "dup")
            fresh().also { it.hash = h; it.ask = ask }
        }
        described(i, data, ti); changed()
        return result(i.id)
    }

    private fun fresh() = Item("t" + seq++).also { it.added = System.currentTimeMillis(); items[it.id] = it }
    private fun magnetName(uri: String): String {
        val raw = Regex("[?&]dn=([^&]+)").find(uri)?.groupValues?.get(1) ?: return "magnet"
        return safe(try { java.net.URLDecoder.decode(raw, "UTF-8") } catch (e: Exception) { raw })
    }

    private fun probe(i: Item) {
        i.status = "probing"; i.error = ""
        val t = Thread({
            try {
                val tmp = File(stateDir, "opis").apply { mkdirs() }
                while (i.probe === Thread.currentThread() && !Thread.interrupted()) {
                    if (!netOk) { Thread.sleep(1000); continue }
                    val s = session()
                    val data = describe(s, i.url, tmp) { i.probe === Thread.currentThread() }
                    if (i.probe !== Thread.currentThread()) return@Thread
                    if (data != null) { i.probe = null; described(i, data, info(parse(data))); return@Thread }
                }
            } catch (e: InterruptedException) { /* wstrzymane */
            } catch (e: Throwable) { if (i.probe === Thread.currentThread()) { i.probe = null; fail(i, if (e is LinkageError) "torrentlib" else "badtorrent") } }
        }, "opis-" + i.id)
        t.isDaemon = true
        i.probe = t
        t.start()
    }

    /**
     * Pyta innych o sam opis (listę plików), nic nie pobierając. Zwraca go razem z trackerami albo null po chwili bez odpowiedzi.
     * (fetchMagnet z biblioteki nie radzi sobie z nowszymi torrentami „hybrydowymi”.)
     */
    private fun describe(s: SessionManager, uri: String, tmp: File, wanted: () -> Boolean): ByteArray? {
        val p = AddTorrentParams.parseMagnetUri(uri); val hash = p.infoHashes.best
        p.savePath = tmp.path
        // dodany jako wstrzymany i dopiero wznowiony: inaczej STOP_WHEN_READY zatrzymuje go, zanim zapyta innych
        p.flags = p.flags.and_(TorrentFlags.AUTO_MANAGED.inv()).or_(TorrentFlags.PAUSED).or_(TorrentFlags.UPLOAD_MODE).or_(TorrentFlags.STOP_WHEN_READY)
        val out = AtomicReference<ByteArray?>(null); val ready = CountDownLatch(1)
        val l = object : AlertListener {
            override fun types() = intArrayOf(AlertType.METADATA_RECEIVED.swig(), AlertType.SAVE_RESUME_DATA.swig(), AlertType.SAVE_RESUME_DATA_FAILED.swig())
            override fun alert(a: Alert<*>) {
                try {
                    val h = (a as TorrentAlert<*>).handle(); if (!h.isValid || h.infoHash() != hash) return
                    if (a.type() == AlertType.METADATA_RECEIVED) h.saveResumeData(TorrentHandle.SAVE_INFO_DICT)
                    else { if (a is SaveResumeDataAlert) out.set(AddTorrentParams.writeResumeDataBuf(a.params())); ready.countDown() }
                } catch (e: Throwable) { System.err.println("Opis torrenta: " + e); ready.countDown() }
            }
        }
        s.addListener(l)
        val ses = SessionHandle(s.swig()); var h: TorrentHandle? = null
        try {
            h = ses.addTorrent(p, ErrorCode(org.libtorrent4j.swig.error_code()))
            h.resume()
            var n = 0
            while (n++ < 240 && wanted() && !ready.await(250, TimeUnit.MILLISECONDS)) { /* czekamy do minuty */ }
        } finally {
            s.removeListener(l)
            h?.let { if (it.isValid) ses.removeTorrent(it, SessionHandle.DELETE_PARTFILE) }
        }
        return out.get()
    }

    private fun described(i: Item, data: ByteArray, ti: TorrentInfo) {
        val fs = ti.files()
        try { desc(i).writeBytes(data) } catch (e: Exception) { fail(i, "disk"); return }
        synchronized(lock) {
            i.hash = ti.infoHash().toHex(); i.name = safe(ti.name())
            i.files = (0 until fs.numFiles()).filter { !fs.padFileAt(it) }.map { Entry(fs.filePath(it), fs.fileSize(it), it) }
            i.size = i.files.sumOf { it.size }; i.status = "choose"
        }
        save()
        if (i.files.size == 1 && !i.ask) choose(i.id, listOf(0))
        changed()
    }

    // ---------- krok 2: pobieranie wybranych plików ----------
    fun choose(id: String, pick: List<Int>): Boolean {
        val i = synchronized(lock) {
            val x = items[id] ?: return false
            val p = pick.distinct().filter { it in x.files.indices }
            if (x.status != "choose" || p.isEmpty()) return false
            x.pick = p; x.size = p.sumOf { x.files[it].size }; x.got = 0; x.status = "downloading"; x.error = ""
            x
        }
        save(); run { start(i) }; changed()
        return true
    }

    private fun start(i: Item) {
        if (i.status != "downloading" || i.handle != null) return
        val src = try { parse(desc(i).readBytes()) } catch (e: Throwable) { fail(i, "badtorrent"); return }
        try {
            val ti = info(src)
            if (i.root.isEmpty()) { // nie nadpisujemy cudzych plików o tej samej nazwie
                val dir = downloads(); var name = i.name; var n = 1
                while (File(dir, name).exists()) name = i.name + " (" + n++ + ")"
                i.root = if (name == i.name) dir.path else File(dir, name).path
            }
            if (!File(i.root).isDirectory && !File(i.root).mkdirs()) { fail(i, "disk"); return }
            val p = AddTorrentParams()
            p.torrentInfo = ti
            p.trackers = src.trackers; p.trackerTiers = src.trackerTiers; p.urlSeeds = src.urlSeeds; p.setDhtNodes(src.dhtNodes)
            p.savePath = i.root
            val want = i.pick.map { i.files[it].n }.toSet()
            p.filePriorities(Array(ti.numFiles()) { if (it in want) Priority.DEFAULT else Priority.IGNORE })
            // Android nie zapisze nazw ze znakami :*?"<>| – najpierw zmieniamy nazwy, potem pobieramy
            val fs = ti.files()
            // (w parametrach dodania, żeby po ponownym starcie rozpoznał to, co już pobrał)
            val rename = (0 until ti.numFiles()).associateWith { safePath(fs.filePath(it)) }.filter { it.value != fs.filePath(it.key) }
            if (rename.isNotEmpty()) p.swig().set_renamed_files(org.libtorrent4j.swig.int_string_map().also { m -> rename.forEach { (n, v) -> m[n] = v } })
            p.flags = p.flags.or_(TorrentFlags.PAUSED).and_(TorrentFlags.AUTO_MANAGED.inv())
            peersOf(i.url).takeIf { it.isNotEmpty() }?.let { p.peers(it) }
            val s = session(); val ec = ErrorCode(org.libtorrent4j.swig.error_code())
            val h = SessionHandle(s.swig()).addTorrent(p, ec)
            if (ec.isError || !h.isValid) { fail(i, "disk"); return }
            i.handle = h
            if (netOk) play(h)
            save()
        } catch (e: LinkageError) { fail(i, "torrentlib") } catch (e: Exception) { fail(i, "disk") }
    }

    /** Adresy źródeł zapisane w samym linku (x.pe=adres:port). */
    private fun peersOf(uri: String) = Regex("[?&]x\\.pe=(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{1,5})(?=&|$)").findAll(uri).take(20).mapNotNull { try { TcpEndpoint(it.groupValues[1], it.groupValues[2].toInt()) } catch (e: Exception) { null } }.toList()

    private fun drop(i: Item) { // koniec wymiany; pobrane dane zostają
        val h = i.handle; i.handle = null; i.speed = 0; i.up = 0; i.peers = 0
        if (h != null && h.isValid) session?.let { SessionHandle(it.swig()).removeTorrent(h, SessionHandle.DELETE_PARTFILE) }
    }
    private fun fail(i: Item, code: String) { synchronized(lock) { i.status = "error"; i.error = code }; run { drop(i) }; save(); changed() }

    private fun tick() {
        val before = activity().first
        for (i in synchronized(lock) { items.values.toList() }) {
            val h = i.handle ?: continue
            if (!h.isValid) continue
            val st = h.status(false)
            i.peers = st.numPeers(); i.up = st.uploadPayloadRate(); i.speed = if (i.status == "downloading") st.downloadPayloadRate() else 0
            if (i.status != "downloading") continue
            if (st.errorCode().isError) { fail(i, "disk"); continue }
            val w = st.totalWanted()
            i.got = if (w > 0) minOf(i.size, (i.size.toDouble() * st.totalWantedDone() / w).toLong()) else 0
            if (st.isFinished && w > 0 && st.totalWantedDone() >= w) finish(i)
        }
        if (before != activity().first) changed()
    }

    private fun finish(i: Item) {
        val out = i.pick.map { File(i.root, safePath(i.files[it].name)) }
        if (!seed) drop(i)
        synchronized(lock) {
            i.got = i.size; i.status = "done"; i.done = System.currentTimeMillis()
            i.path = File(i.root, safePath(i.files[i.pick[0]].name).substringBefore('/')).path
        }
        save(); changed()
        exec.schedule({ try { finished(out.filter { it.exists() }) } catch (e: Throwable) { /* pliki i tak są w folderze */ } }, 1500, TimeUnit.MILLISECONDS)
    }

    fun act(id: String, a: String): Boolean {
        val i = synchronized(lock) { items[id] } ?: return false
        when (a) {
            "pause" -> { if (!i.live) return false; stopProbe(i); synchronized(lock) { i.status = "paused"; i.speed = 0; i.peers = 0 }; run { i.handle?.let { if (it.isValid) hold(it) } } }
            "resume" -> {
                if (i.status != "paused" && i.status != "error") return false
                i.error = ""
                if (i.pick.isNotEmpty()) { i.status = "downloading"; run { val h = i.handle; if (h != null && h.isValid) { if (netOk) play(h) } else { i.handle = null; start(i) } } }
                else if (i.files.isNotEmpty()) i.status = "choose"
                else if (i.url.isNotEmpty()) probe(i) else return false
            }
            "unseed" -> run { drop(i) }
            "cancel", "remove" -> {
                stopProbe(i); val junk = i.status != "done" && i.root.isNotEmpty()
                synchronized(lock) { items.remove(id) }
                run { drop(i); desc(i).delete(); if (junk) exec.schedule({ clean(i) }, 1200, TimeUnit.MILLISECONDS) }
            }
            else -> return false
        }
        save(); changed()
        return true
    }
    private fun stopProbe(i: Item) { val t = i.probe; i.probe = null; t?.interrupt() }

    private fun clean(i: Item) { // anulowany torrent: tylko jego pliki i puste po nich foldery
        val root = File(i.root); val dirs = HashSet<File>()
        for (n in i.pick) {
            val f = File(root, safePath(i.files[n].name)); f.delete()
            var d = f.parentFile
            while (d != null && d != root && d.path.startsWith(root.path)) { dirs.add(d); d = d.parentFile }
        }
        dirs.sortedByDescending { it.path.length }.forEach { it.delete() } // delete() nie usuwa niepustych
        if (root != downloads()) root.delete()
    }

    fun clearDone() { synchronized(lock) { items.values.filter { it.status == "done" && it.handle == null }.map { it.id } }.forEach { act(it, "remove") } }
    fun pauseAll() { synchronized(lock) { items.values.toList() }.forEach { if (it.live) act(it.id, "pause") else if (it.handle != null) act(it.id, "unseed") } }

    fun close() { // tylko w próbach: na telefonie sesja żyje razem z procesem
        synchronized(lock) { items.values.toList() }.forEach { val t = it.probe; stopProbe(it); t?.join(5000) } // pytania o opis kończą się przed sesją
        exec.shutdown(); exec.awaitTermination(5, TimeUnit.SECONDS); session?.stop(); session = null; save()
    }

    companion object {
        /** Opis torrenta: zwykły plik .torrent albo opis zapisany z linku magnet. Razem z trackerami i adresami źródeł. */
        fun parse(data: ByteArray): AddTorrentParams {
            val ec = org.libtorrent4j.swig.error_code(); val buf = Vectors.bytes2byte_vector(data)
            val magnet = String(data, 0, minOf(data.size, 4096), Charsets.ISO_8859_1).contains("libtorrent resume file")
            val p = if (magnet) libtorrent.read_resume_data_ex(buf, ec) else {
                val n = org.libtorrent4j.swig.bdecode_node()
                require(org.libtorrent4j.swig.bdecode_node.bdecode(buf, n, ec) == 0) { "bdecode" }
                libtorrent.load_torrent_parsed(n, ec, org.libtorrent4j.swig.load_torrent_limits())
            }
            buf.clear() // bufor musi żyć aż do końca odczytu
            require(ec.value() == 0) { ec.message() }
            return AddTorrentParams(p)
        }
        private val BAD = Regex("[\\u0000-\\u001f\\u007f\"*:<>?\\\\|]")
        /** Własna kopia opisu: ta z biblioteki wskazuje na pamięć parametrów i znika razem z nimi. */
        fun info(p: AddTorrentParams) = TorrentInfo(org.libtorrent4j.swig.torrent_info(requireNotNull(p.swig().ti_ptr()) { "opis" }))
        fun safePart(s: String): String {
            var t = BAD.replace(s, "_").trimEnd('.', ' ')
            while (t.toByteArray().size > 200) t = t.substring(0, t.length - 1).let { c -> val e = s.substringAfterLast('.', ""); if (e.length in 1..5 && !c.endsWith(".$e")) c.dropLast(e.length + 2).trimEnd() + ".$e" else c }
            return if (t.isEmpty() || t == "." || t == "..") "_" else t
        }
        fun safePath(p: String) = p.split('/').filter { it.isNotEmpty() }.joinToString("/") { safePart(it) }.ifEmpty { "_" }
        fun safe(s: String) = safePart(s.replace('/', '_'))
    }
}
