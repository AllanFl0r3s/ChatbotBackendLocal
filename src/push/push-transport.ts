import { Injectable } from '@nestjs/common';
import type * as webPush from 'web-push';
@Injectable()
export class PushTransport {
  async send(
    subscription: webPush.PushSubscription,
    payload: string,
    vapid: NonNullable<webPush.RequestOptions['vapidDetails']>,
  ) {
    const provider = await import('web-push');
    return provider.sendNotification(subscription, payload, {
      vapidDetails: vapid,
      TTL: 120,
      timeout: 7000,
    });
  }
}
