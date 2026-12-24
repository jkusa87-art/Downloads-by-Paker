package io.github.jkusa87art.downloads

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaScannerConnection
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.text.format.Formatter
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.io.File

/** Jeden silnik torrentów na cały program; działa dalej po zamknięciu okna dzięki TorrentService. */
object TorrentHub {
    @Volatile private var engine: Torrents? = null
    @Volatile var texts: Context? = null
    private val ui = Handler(Looper.getMainLooper())

    /** Biblioteka działa od Androida 9. */
    val supported get() = Build.VERSION.SDK_INT >= 28

    @Synchronized
    fun get(c: Context): Torrents {
        engine?.let { return it }
        val app = c.applicationContext
        @Suppress("DEPRECATION")
        val t = Torrents(
            File(app.filesDir, "torrenty"), { File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), PakerFolder.sub(app)).apply { mkdirs() } },
            finished = { l -> if (l.isNotEmpty()) MediaScannerConnection.scanFile(app, l.map { it.path }.toTypedArray(), null, null) },
            changed = { ui.post { service(app) } },
        )
        engine = t
        watch(app)
        return t
    }

    /** Usługa kończy się sama, gdy nic nie zostało do pobrania. */
    private fun service(app: Context) {
        val e = engine ?: return
        if (e.activity().first > 0) try { ContextCompat.startForegroundService(app, Intent(app, TorrentService::class.java)) } catch (x: Exception) { /* z tła nie wolno: usługa już działa albo ruszy po otwarciu programu */ }
    }

    private fun watch(app: Context) {
        val cm = app.getSystemService(ConnectivityManager::class.java)
        cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) = check(app, c)
            override fun onLost(n: Network) = check(app, null)
        })
        check(app)
    }
    fun check(c: Context, caps: NetworkCapabilities? = c.getSystemService(ConnectivityManager::class.java).let { it.getNetworkCapabilities(it.activeNetwork) }) {
        val e = engine ?: return
        e.setNetwork(caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && (!e.wifiOnly || caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)))
    }
}

class TorrentService : Service() {
    private val ui = Handler(Looper.getMainLooper())
    private var last = 0
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private val refresh = object : Runnable { override fun run() { if (TorrentHub.get(this@TorrentService).activity().first == 0 && stopSelfResult(last)) return; show(); ui.postDelayed(this, 2000) } }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        last = startId
        if (intent?.action == PAUSE) TorrentHub.get(this).pauseAll()
        val c = TorrentHub.texts ?: this
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, c.getString(R.string.torrents), NotificationManager.IMPORTANCE_LOW))
        try {
            ServiceCompat.startForeground(this, 5, build(), if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MANIFEST else 0)
        } catch (e: Exception) { stopSelf(startId); return START_NOT_STICKY }
        if (TorrentHub.get(this).activity().first == 0) { stopSelfResult(startId); return START_NOT_STICKY }
        if (wake == null) {
            wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "paker:torrent").apply { setReferenceCounted(false) }
            @Suppress("DEPRECATION")
            wifi = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "paker:torrent").apply { setReferenceCounted(false) }
        }
        wake?.acquire(12L * 3600 * 1000); wifi?.acquire()
        ui.removeCallbacks(refresh); ui.postDelayed(refresh, 2000)
        return START_NOT_STICKY
    }

    private fun build() = (TorrentHub.texts ?: this).let { c ->
        val (n, speed) = TorrentHub.get(this).activity()
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle(c.getString(R.string.torrents) + ": " + n)
            .setContentText("↓ " + Formatter.formatShortFileSize(c, speed.toLong()) + "/s").setOngoing(true).setOnlyAlertOnce(true).setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flags))
            .addAction(android.R.drawable.ic_media_pause, c.getString(R.string.pause), PendingIntent.getService(this, 2, Intent(this, TorrentService::class.java).setAction(PAUSE), flags)).build()
    }
    private fun show() { try { getSystemService(NotificationManager::class.java).notify(5, build()) } catch (e: Exception) { /* bez zgody na powiadomienia */ } }

    override fun onDestroy() {
        ui.removeCallbacks(refresh)
        wake?.let { if (it.isHeld) it.release() }
        wifi?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }

    private companion object { const val CHANNEL = "torrenty"; const val PAUSE = "pause" }
}
