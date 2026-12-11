import { settings } from '@devvit/web/server';
import { digestSettingsFromStored, type DigestSettings } from '../digest/settings.ts';

export type { DigestSettings };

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
  return digestSettingsFromStored({ day, hour, delivery, anonymizeMods });
}
