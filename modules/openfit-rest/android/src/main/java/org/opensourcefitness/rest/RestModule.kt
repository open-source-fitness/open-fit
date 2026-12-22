package org.opensourcefitness.rest

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.notifications.notifications.model.NotificationRequest
import expo.modules.notifications.notifications.triggers.DateTrigger
import expo.modules.notifications.service.delegates.ExpoSchedulingDelegate
import org.json.JSONObject

class RestModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext).applicationContext

  override fun definition() = ModuleDefinition {
    Name("OpenFitRest")
    Events("adjusted")
    OnStartObserving {
      Countdown.listener = { id, action -> sendEvent("adjusted", mapOf("id" to id, "action" to action)) }
    }
    OnStopObserving { Countdown.listener = null }
    OnDestroy { Countdown.listener = null }
    Function("pendingDeadline") { id: String -> Countdown.pending(context, id)?.toDouble() }
    AsyncFunction("publish") { data: String? -> Countdown.publish(context, data?.let { JSONObject(it) }) }
  }
}

// The explicit receiver also runs when no React instance exists.
class RestReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    Countdown.adjust(context, intent.data?.lastPathSegment ?: return, intent.action ?: return)
  }
}

private object Countdown {
  private const val CHANNEL = "openfit-rest-countdown"
  private val progress = Handler(Looper.getMainLooper())
  private const val DISPLAY = 70223
  @Volatile var listener: ((String, String) -> Unit)? = null

  private fun store(context: Context) = context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)
  private fun current(context: Context) = store(context).getString("rest", null)?.let { JSONObject(it) }

  @Synchronized fun pending(context: Context, id: String): Long? {
    val rest = current(context) ?: return null
    return if (rest.getString("id") == id && rest.optBoolean("pending")) rest.getLong("deadline") else null
  }

  @Synchronized fun publish(context: Context, rest: JSONObject?) {
    // An action from the shade may have won a race against an earlier JS publish.
    if (rest != null) {
      val pending = pending(context, rest.getString("id"))
      if (pending != null && pending != rest.getLong("deadline")) return
    }
    display(context, rest)
  }

  @Synchronized fun adjust(context: Context, id: String, action: String) {
    val rest = current(context) ?: return
    if (rest.getString("id") != id) return
    val now = System.currentTimeMillis()
    val deadline = rest.getLong("deadline")
    if (now >= deadline) {
      NotificationManagerCompat.from(context).cancel(DISPLAY)
      return
    }
    val updated = when (action) {
      "extend" -> minOf(now + rest.getLong("maxMs"), deadline + rest.getLong("stepMs"))
      "shorten" -> deadline - rest.getLong("stepMs")
      "skip" -> 0L
      else -> return
    }.let { if (it <= now) 0L else it }
    rest.put("durationSeconds", rest.getDouble("durationSeconds") + (updated - deadline) / 1000.0)
    rest.put("deadline", updated).put("pending", true)
    // Keep the same completion alert identity, content and user's sound/haptic channel.
    val scheduler = ExpoSchedulingDelegate(context)
    val key = rest.getString("notificationId")
    scheduler.getScheduledNotification(key)?.let { original ->
      if (updated == 0L) scheduler.removeScheduledNotifications(listOf(key))
      else scheduler.scheduleNotification(NotificationRequest(key, original.content,
        DateTrigger((original.trigger as? DateTrigger)?.channelId, updated)))
    }
    display(context, rest)
    listener?.invoke(id, action)
  }

  private fun display(context: Context, rest: JSONObject?) {
    progress.removeCallbacksAndMessages(null)
    val manager = NotificationManagerCompat.from(context)
    val previousId = current(context)?.getString("id")
    // Persist the absolute deadline before notifying JS. Zero is a pending silent skip.
    store(context).edit().putString("rest", rest?.toString()).apply()
    val alarm = context.getSystemService(AlarmManager::class.java)
    if (Build.VERSION.SDK_INT < 26 && previousId != null) alarm.cancel(command(context, previousId, "expire"))
    val now = System.currentTimeMillis()
    val deadline = rest?.getLong("deadline") ?: 0L
    if (rest == null || deadline <= now || !manager.areNotificationsEnabled()) {
      manager.cancel(DISPLAY)
      return
    }
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Rest countdown", NotificationManager.IMPORTANCE_LOW))
    }
    val id = rest.getString("id")
    val stepSeconds = rest.getLong("stepMs") / 1000
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentIntent(openExercise(context, rest))
      .setContentTitle(rest.getString("exerciseName"))
      .setContentText(rest.getString("target"))
      .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
      .setWhen(deadline).setUsesChronometer(true).setChronometerCountDown(true)
      .addAction(0, "−${stepSeconds}s", command(context, id, "shorten"))
      .addAction(0, "+${stepSeconds}s", command(context, id, "extend"))
      .addAction(0, "Skip rest", command(context, id, "skip"))
    if (Build.VERSION.SDK_INT >= 36 && manager.canPostPromotedNotifications()) {
      notification.setRequestPromotedOngoing(true)
    }
    if (Build.VERSION.SDK_INT < 26) {
      alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, deadline, command(context, id, "expire"))
    }
    updateRing(manager, notification, deadline, rest.getDouble("durationSeconds") * 1000, true)
  }

  // The system chronometer continues independently when our process sleeps.
  // Refresh the decorative ring only while this notification remains visible.
  @Synchronized private fun updateRing(manager: NotificationManagerCompat, builder: NotificationCompat.Builder,
                                      deadline: Long, duration: Double, first: Boolean) {
    val left = deadline - System.currentTimeMillis()
    if (left <= 0) return
    try {
      if (!first && manager.activeNotifications.none { it.id == DISPLAY }) return
      val icon = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(icon)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 10f
        color = 0xffb6ccc0.toInt()
      }
      canvas.drawCircle(48f, 48f, 41f, paint)
      paint.color = 0xff198653.toInt()
      canvas.drawArc(7f, 7f, 89f, 89f, -90f, (360 * left / duration).toFloat(), false, paint)
      manager.notify(DISPLAY, builder.setLargeIcon(icon).setTimeoutAfter(left).build())
      val interval = maxOf(2000L, (duration / 30).toLong())
      if (left > interval) progress.postDelayed({ updateRing(manager, builder, deadline, duration, false) }, interval)
    } catch (_: SecurityException) {
      // Permission can change while the notification is being built.
      manager.cancel(DISPLAY)
    }
  }

  private fun openExercise(context: Context, rest: JSONObject): PendingIntent {
    val destination = Uri.Builder().scheme("librelift").authority("templates").appendPath("active-exercise")
      .appendQueryParameter("sessionId", rest.getString("sessionId"))
      .appendQueryParameter("exerciseId", rest.getString("sessionExerciseId"))
      .appendQueryParameter("afterSet", rest.getInt("setNumber").toString())
      .build()
    val intent = Intent(Intent.ACTION_VIEW, destination).setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun command(context: Context, id: String, action: String): PendingIntent {
    val intent = Intent(context, RestReceiver::class.java)
      .setAction(action).setData(Uri.Builder().scheme("rest").authority("openfit").appendPath(id).build())
    return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}
