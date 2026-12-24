package io.github.jkusa87art.downloads

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout

/** Telefon trzymany bokiem: tło programu sięga krawędzi ekranu (bez czarnego pasa przy aparacie), a treść zostaje w bezpiecznym polu. */
object PakerEdge {
    @SuppressLint("NewApi")
    fun wrap(a: Activity, content: View): View {
        if (Build.VERSION.SDK_INT < 28) return content
        val frame = FrameLayout(a)
        frame.addView(content, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        a.window.attributes = a.window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        frame.setOnApplyWindowInsetsListener { v, insets ->
            val cut = insets.displayCutout
            v.setPadding(cut?.safeInsetLeft ?: 0, 0, cut?.safeInsetRight ?: 0, 0)
            insets
        }
        var shown = 0
        frame.viewTreeObserver.addOnPreDrawListener { // kolor paska stanu zmienia się razem z trybem jasny / ciemny
            @Suppress("DEPRECATION") val c = a.window.statusBarColor
            if (c != shown) { shown = c; frame.setBackgroundColor(c); a.window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(c)) }
            true
        }
        return frame
    }
}
