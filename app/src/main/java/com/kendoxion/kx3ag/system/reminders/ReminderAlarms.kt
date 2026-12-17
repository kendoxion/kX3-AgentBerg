package com.kendoxion.kx3ag.system.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.annotation.SuppressLint
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.net.toUri
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.db.ReminderEntity
import com.kendoxion.kx3ag.system.notifications.AppChannel
import com.kendoxion.kx3ag.system.notifications.AppNotifications

class ReminderAlarms(private val context: Context) {
    private val alarms: AlarmManager? = context.getSystemService(AlarmManager::class.java)

    val canScheduleExact: Boolean
        get() = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms?.canScheduleExactAlarms() == true

    val canNotify: Boolean get() = AppNotifications.canPost(context)

    fun schedule(reminder: ReminderEntity) {
        val manager = alarms ?: return
        val trigger = firePendingIntent(reminder.id)
        if (canScheduleExact) {
            try {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.triggerAt, trigger)
                return
            } catch (_: SecurityException) {
                // Fall back to inexact alarm on Android 12-15 if exact alarm permission was revoked mid-flight.
            }
        }
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.triggerAt, trigger)
    }

    fun cancel(reminderId: String) {
        alarms?.cancel(firePendingIntent(reminderId))
        NotificationManagerCompat.from(context).cancel(reminderId, NOTIFICATION_ID)
    }

    @SuppressLint("MissingPermission")
    fun notify(reminder: ReminderEntity) {
        if (!canNotify) return
        val notification = NotificationCompat.Builder(context, AppChannel.REMINDERS.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.reminder_notification_title))
            .setContentText(reminder.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(reminder.text))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setWhen(reminder.triggerAt)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(AppNotifications.openChatIntent(context, reminder.chatId, reminder.id.hashCode()))
            .build()
        NotificationManagerCompat.from(context).notify(reminder.id, NOTIFICATION_ID, notification)
    }

    private fun firePendingIntent(reminderId: String): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java)
            .setAction(ReminderReceiver.ACTION_FIRE)
            .setData("$URI_PREFIX$reminderId".toUri())
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        private const val NOTIFICATION_ID = 4_100
        private const val URI_PREFIX = "kx3ag://reminder/"

        fun reminderId(intent: Intent): String? = intent.dataString?.removePrefix(URI_PREFIX)?.takeIf { it.isNotEmpty() }
    }
}
