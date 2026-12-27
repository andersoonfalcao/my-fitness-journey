package app.forma.musica;

import android.service.notification.NotificationListenerService;

/**
 * Android only lets an app see another app's player if it has "acesso às notificações". This service exists for that
 * permission alone: it reads no notification.
 */
public class MusicAccess extends NotificationListenerService {}
