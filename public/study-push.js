self.addEventListener('push', event => {
  let tag = 'study-reminder';
  try { tag = event.data.json().tag || tag; } catch { /* A generic reminder is safe without a payload. */ }
  event.waitUntil(self.registration.showNotification('Student Tracker reminder', {
    body: 'Open your inbox to see the reminder.', tag, renotify: false,
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/app/inbox'));
});
