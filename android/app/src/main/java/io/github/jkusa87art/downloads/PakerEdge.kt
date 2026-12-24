package io.github.jkusa87art.downloads

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.FrameLayout

/**
 * Standard Paker: wszystko dookoła programu (pasek stanu, pas przy aparacie, przyciski Androida) ma zawsze kolor programu.
 * Kolory podaje strona (paker-ads.js), więc zmieniają się razem z trybem jasny / ciemny. Treść zostaje w bezpiecznym polu.
 */
object PakerEdge {
    /** Tło okna: u góry kolor górnej belki, w środku kolor strony, na dole kolor dolnej belki. */
    private class Look(color: Int) : Drawable() {
        var top = color; var page = color; var bottom = color
        var head = 0f; var foot = -1f; var y0 = 0
        private val paint = Paint()
        override fun draw(canvas: Canvas) {
            val b = bounds; val w = b.width().toFloat()
            canvas.drawColor(page)
            if (foot > 0) { paint.color = bottom; canvas.drawRect(0f, y0 + foot, w, b.height().toFloat(), paint) }
            paint.color = top; canvas.drawRect(0f, 0f, w, y0 + head, paint)
        }
        override fun setAlpha(alpha: Int) {}
        override fun setColorFilter(filter: ColorFilter?) {}
        @Deprecated("Deprecated in Java") override fun getOpacity(): Int = PixelFormat.OPAQUE
    }

    private fun light(c: Int) = Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114 > 150000

    @Suppress("DEPRECATION")
    private fun icons(a: Activity, top: Int, bottom: Int) {
        if (Build.VERSION.SDK_INT < 26) return
        val d = a.window.decorView; var f = d.systemUiVisibility
        f = if (light(top)) f or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR else f and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
        f = if (light(bottom)) f or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR else f and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
        if (f != d.systemUiVisibility) d.systemUiVisibility = f
    }

    private fun webIn(v: View): WebView? {
        if (v is WebView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) webIn(v.getChildAt(i))?.let { return it }
        return null
    }

    @SuppressLint("NewApi", "JavascriptInterface")
    @Suppress("DEPRECATION")
    fun wrap(a: Activity, content: View): View {
        if (Build.VERSION.SDK_INT < 28) return content
        val frame = FrameLayout(a)
        frame.addView(content, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        a.window.attributes = a.window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        if (Build.VERSION.SDK_INT >= 29) { a.window.isNavigationBarContrastEnforced = false; a.window.isStatusBarContrastEnforced = false }
        frame.setOnApplyWindowInsetsListener { v, insets ->
            val cut = insets.displayCutout
            v.setPadding(cut?.safeInsetLeft ?: 0, 0, cut?.safeInsetRight ?: 0, 0)
            insets.consumeDisplayCutout() // miejsce na aparat jest już odjęte: strona nie może odjąć go drugi raz
        }
        val look = Look(a.window.statusBarColor)
        a.window.setBackgroundDrawable(look)
        var told = false
        var shown = a.window.statusBarColor
        val at = IntArray(2)
        frame.viewTreeObserver.addOnPreDrawListener {
            val c = a.window.statusBarColor
            if (!told && c != shown) { shown = c; look.top = c; look.page = c; look.bottom = c; look.invalidateSelf() }
            frame.getLocationInWindow(at)
            if (at[1] != look.y0) { look.y0 = at[1]; look.invalidateSelf() }
            true
        }
        webIn(content)?.addJavascriptInterface(object {
            /** Kolory jako liczby RGB, wysokości w pikselach ekranu liczone od góry strony. */
            @JavascriptInterface fun look(top: Int, head: Double, page: Int, foot: Double, bottom: Int) {
                a.runOnUiThread {
                    if (a.isFinishing || a.isDestroyed) return@runOnUiThread
                    told = true
                    look.top = top or Color.BLACK; look.page = page or Color.BLACK; look.bottom = bottom or Color.BLACK
                    look.head = head.toFloat(); look.foot = foot.toFloat(); look.invalidateSelf()
                    val side = a.resources.displayMetrics.let { it.widthPixels > it.heightPixels }
                    val nav = if (side) look.page else look.bottom
                    a.window.statusBarColor = look.top; a.window.navigationBarColor = nav
                    icons(a, look.top, nav)
                }
            }
        }, "PakerEdge")
        return frame
    }
}
