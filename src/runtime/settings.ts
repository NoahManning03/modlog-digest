import { settings } from '@devvit/web/server';
import {
  DEFAULT_DIGEST_DAY,
  DEFAULT_DIGEST_HOUR,
  parseBoolean,
  parseDay,
  parseDelivery,
  parseHour,
  type DeliveryMode,
} from '../digest/settings.ts';

export type DigestSettings = {
  day: number;
  hour: number;
  delivery: DeliveryMode;
  anonymizeMods: boolean;
};

async function readSetting(name: string): Promise<unknown> {
  try {
    return await settings.get(name);
  } catch (error) {
    console.error(`Could not read setting ${name}`, error instanceof Error ? error.message : 'unknown');
    return undefined;
  }
}

export async function readDigestSettings(): Promise<DigestSettings> {
  const [day, hour, delivery, anonymizeMods] = await Promise.all([
    readSetting('digestDay'),
    readSetting('digestHour'),
    readSetting('delivery'),
    readSetting('anonymizeMods'),
  ]);
  return {
    day: parseDay(day) ?? DEFAULT_DIGEST_DAY,
    hour: parseHour(hour) ?? DEFAULT_DIGEST_HOUR,
    delivery: parseDelivery(delivery),
    anonymizeMods: parseBoolean(anonymizeMods, false),
  };
}
