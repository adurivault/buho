import { expect, it } from 'vitest';
import { deviceFamily } from './watching';

it.each([
    ['Google Chromecast V3 Streaming Stick', 'TV'],
    ['Sony Android TV 2017', 'TV'],
    ['AppleTV14,1', 'TV'],
    ['Xiaomi MIBOX3', 'TV'],
    ['Fire TV Stick 4K', 'TV'],
    ['PS4', 'Console'],
    ['Fire HD 10', 'Tablet'],
    ['iPhone XR', 'Phone'],
    ['Android DefaultWidevineL3Phone Android Phone', 'Phone'],
    ['Netflix Chrome MAC (Cadmium)', 'Computer'],
    ['MacBookPro18,1', 'Computer'],
    ['Mac14,2', 'Computer'],
    ['Time Machine', 'Other'],
    ['Frobnicator', 'Other'],
])('takes "%s" for a device of the kind %s', (device, family) => {
    expect(deviceFamily(device)).toBe(family);
});
