package com.honeystarlight.mobilebridge

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import androidx.appcompat.widget.AppCompatTextView

/**
 * TextView that draws a crisp outer stroke pass before the fill pass when outline mode is active,
 * ensuring floating lyrics stay sharp over both bright white and dark app backgrounds.
 */
class OutlinedLyricTextView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : AppCompatTextView(context, attrs, defStyleAttr) {

    var strokeEnabled: Boolean = false
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }

    var outlineColor: Int = Color.argb(235, 16, 12, 20)
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }

    var outlineWidthPx: Float = 5f
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }

    override fun onDraw(canvas: Canvas) {
        if (strokeEnabled && outlineWidthPx > 0f) {
            val savedColor = currentTextColor
            val paint = paint
            paint.style = Paint.Style.STROKE
            paint.strokeJoin = Paint.Join.ROUND
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeWidth = outlineWidthPx
            setTextColor(outlineColor)
            super.onDraw(canvas)

            paint.style = Paint.Style.FILL
            setTextColor(savedColor)
            super.onDraw(canvas)
        } else {
            paint.style = Paint.Style.FILL
            super.onDraw(canvas)
        }
    }
}
