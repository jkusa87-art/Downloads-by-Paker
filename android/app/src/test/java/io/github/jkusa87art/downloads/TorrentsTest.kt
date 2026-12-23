package io.github.jkusa87art.downloads

import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.TorrentBuilder
import org.libtorrent4j.TorrentInfo
import java.io.File
import java.nio.file.Files
import java.util.Random

/** Prawdziwe torrenty bez internetu: jedna sesja udostępnia folder, silnik programu pobiera od niej. */
class TorrentsTest {
    private lateinit var root: File
    private lateinit var out: File
    private lateinit var seeder: SessionManager
    private lateinit var data: ByteArray
    private lateinit var info: TorrentInfo
    private var port = 0
    private val a = ByteArray(900_000).also { Random(1).nextBytes(it) }
    private val b = ByteArray(2_500_000).also { Random(2).nextBytes(it) }

    private fun <T : Any> wait(what: String, ms: Long = 40000, f: () -> T?): T {
        val t = System.currentTimeMillis()
        while (true) { f()?.let { return it }; if (System.currentTimeMillis() - t > ms) throw AssertionError("czas minął: $what"); Thread.sleep(50) }
    }
    private fun Torrents.item(id: String): JSONObject? = list().let { l -> (0 until l.length()).map { l.getJSONObject(it) }.find { it.getString("id") == id } }
    private fun Torrents.await(id: String, st: String) = wait("$id: $st (teraz: ${item(id)})") { item(id)?.takeIf { if (it.getString("status") == "error") throw AssertionError(it.toString()); it.getString("status") == st } }
    private fun engine(state: String = "stan") = Torrents(File(root, state), { out }, network = false)
    /** Nadawca zwalnia, żeby zdążyć zatrzymać pobieranie w połowie (limit programu nie dotyczy adresów lokalnych). */
    private fun slow(n: Int) = seeder.find(info.infoHash()).setUploadLimit(n)
    private val magnet get() = "magnet:?xt=urn:btih:" + info.infoHash().toHex() + "&dn=Paczka&x.pe=127.0.0.1:" + port

    @Before fun start() {
        root = Files.createTempDirectory("paker-tor").toFile(); out = File(root, "pobrane").apply { mkdirs() }
        val src = File(root, "zrodlo/Paczka"); File(src, "b: drugi").mkdirs()
        File(src, "a.bin").writeBytes(a); File(src, "b: drugi/b?.bin").writeBytes(b)
        data = TorrentBuilder().path(src).generate().entry().bencode()
        info = TorrentInfo(data)
        val p = SettingsPack(); p.isEnableDht = false; p.isEnableLsd = false; p.listenInterfaces("127.0.0.1:0")
        seeder = SessionManager(); seeder.start(SessionParams(p)); seeder.download(info, src.parentFile)
        wait("udostępnianie") { seeder.find(info.infoHash())?.takeIf { it.isValid && it.status(true).isSeeding } }
        port = wait("port") { seeder.swig().listen_port().takeIf { it > 0 } }
    }
    @After fun stop() { seeder.stop(); root.deleteRecursively() }

    @Test fun magnetWyborIPobranie() {
        val e = engine()
        assertEquals("badurl", e.addMagnet("magnet:?xt=zle").getString("error"))
        val id = e.addMagnet(magnet).getString("id")
        assertEquals("dup", e.addMagnet(magnet).getString("error"))
        val i = e.await(id, "choose")
        assertEquals("Paczka", i.getString("name")); assertEquals(0, out.list()!!.size)
        val f = i.getJSONArray("files"); assertEquals(2, f.length())
        val n = (0 until 2).first { f.getJSONObject(it).getString("name").endsWith("b?.bin") }
        assertFalse(e.choose(id, listOf())); assertFalse(e.choose(id, listOf(9)))
        assertTrue(e.choose(id, listOf(n)))
        assertFalse(e.await(id, "done").getBoolean("seeding"))
        // znaki niedozwolone na telefonie są zamienione, niewybrany plik nie powstaje
        val file = File(out, "Paczka/b_ drugi/b_.bin")
        wait("zapis") { file.takeIf { it.isFile && it.length() == b.size.toLong() && it.readBytes().contentEquals(b) } }
        assertFalse(File(out, "Paczka/a.bin").exists())
        wait("sprzątanie") { true.takeIf { out.list()!!.toList() == listOf("Paczka") } }
        e.close()
    }

    @Test fun wznowieniePoPonownymStarcieIAnulowanie() {
        File(out, "Paczka").mkdirs(); File(out, "Paczka/moje.txt").writeText("nie ruszać")
        val e = engine(); slow(600_000); e.setOpts("{\"auto\":false}")
        val id = e.addMagnet(magnet).getString("id"); e.await(id, "choose"); e.choose(id, listOf(0, 1))
        wait("początek") { e.item(id)!!.getLong("got").takeIf { it > 400_000 } }
        e.close()
        val g = engine()
        assertEquals("paused", g.item(id)!!.getString("status")); slow(0)
        assertTrue(g.act(id, "resume")); g.await(id, "done")
        val dir = File(out, "Paczka (1)")
        wait("pliki") { true.takeIf { File(dir, "Paczka/a.bin").let { it.isFile && it.readBytes().contentEquals(a) } && File(dir, "Paczka/b_ drugi/b_.bin").let { it.isFile && it.readBytes().contentEquals(b) } } }
        assertEquals("nie ruszać", File(out, "Paczka/moje.txt").readText())
        // plik .torrent zamiast linku nie ma adresu źródła: anulowanie w trakcie sprząta po sobie
        slow(300_000)
        val c = g.addMagnet(magnet).getString("id"); assertNotEquals(id, c); g.await(c, "choose"); g.choose(c, listOf(0, 1))
        wait("trzeci") { g.item(c)!!.getLong("got").takeIf { it > 50_000 } }
        g.setNetwork(false); assertTrue(g.item(c)!!.getBoolean("wait")); g.setNetwork(true)
        g.act(c, "cancel")
        wait("sprzątanie") { true.takeIf { out.list()!!.toSortedSet() == sortedSetOf("Paczka", "Paczka (1)") } }
        g.close()
    }

    /** Opis z linku i z pliku zachowuje trackery; bez nich torrent spoza DHT nie znalazłby źródeł. */
    @Test fun trackery() {
        val t = Torrents.parse(TorrentBuilder().path(File(root, "zrodlo/Paczka")).addTracker("http://127.0.0.1:9/announce").generate().entry().bencode())
        assertEquals(listOf("http://127.0.0.1:9/announce"), t.trackers)
        val e = engine(); val id = e.addMagnet(magnet + "&tr=http%3A%2F%2F127.0.0.1%3A9%2Fannounce").getString("id"); e.await(id, "choose"); e.close()
        assertEquals(listOf("http://127.0.0.1:9/announce"), Torrents.parse(File(root, "stan/torrents/$id.torrent").readBytes()).trackers)
    }

    @Test fun ustawienia() {
        val e = engine(); slow(600_000)
        e.setOpts("{\"torActive\":2,\"ratio\":1.5,\"torConns\":9999,\"port\":-4,\"altOn\":true,\"altLimit\":0,\"inOrder\":true,\"encrypt\":false}")
        assertEquals(2, e.opts().getInt("torActive")); assertEquals(500, e.opts().getInt("torConns")); assertEquals(0, e.opts().getInt("port")); assertTrue(e.opts().getBoolean("slow"))
        // harmonogram przez północ: poniedziałek 22:00–6:00 obejmuje wtorek rano, ale nie poniedziałek rano
        e.setOpts("{\"altOn\":false,\"sched\":true,\"schedFrom\":1320,\"schedTo\":360,\"schedDays\":1}")
        fun at(d: Int, h: Int) = java.util.GregorianCalendar(2024, 0, d, h, 0) // 1.01.2024 to poniedziałek
        assertTrue(e.slow(at(1, 23))); assertTrue(e.slow(at(2, 5))); assertFalse(e.slow(at(1, 5))); assertFalse(e.slow(at(2, 7))); assertFalse(e.slow(at(2, 23)))
        // po ponownym uruchomieniu torrent wraca sam
        val id = e.addMagnet(magnet).getString("id"); e.await(id, "choose"); e.choose(id, listOf(0, 1))
        wait("początek") { e.item(id)!!.getLong("got").takeIf { it > 300_000 } }
        e.close(); slow(0)
        val g = engine(); g.await(id, "done"); assertEquals(1.5, g.opts().getDouble("ratio"), 0.0); g.close()
    }

    @Test fun plikTorrent() {
        val e = engine()
        assertEquals("badtorrent", e.addFile("to nie jest torrent, tylko zwykły tekst".toByteArray()).getString("error"))
        val id = e.addFile(data).getString("id")
        assertEquals("choose", e.item(id)!!.getString("status"))
        assertEquals("_", Torrents.safePath("..")); assertEquals("a/_/b_c", Torrents.safePath("/a/../b:c"))
        assertTrue(Torrents.safePart("ż".repeat(300) + ".mkv").let { it.endsWith(".mkv") && it.toByteArray().size <= 200 })
        e.close()
        assertArrayEquals(data, File(root, "stan/torrents/$id.torrent").readBytes())
    }
}
