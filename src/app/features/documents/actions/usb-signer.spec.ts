import { afterEach, describe, expect, it } from 'vitest';
import { SigningCancelled, UsbSigner } from './usb-signer';

/** Answers the next request as the extension does. */
const answer = (event: string, detail: unknown) => {
  const asked: unknown[] = [];
  const on = (e: Event) => {
    asked.push((e as CustomEvent).detail);
    queueMicrotask(() => document.documentElement.dispatchEvent(new CustomEvent(event, { bubbles: true, detail })));
  };
  window.addEventListener('signFileHash', on, { once: true });
  return asked;
};

describe('UsbSigner', () => {
  afterEach(() => document.getElementById('addonProperties')?.remove());

  it('finds the extension by the mark it leaves in the page', () => {
    const s = new UsbSigner();
    expect(s.version()).toBeNull();
    document.body.insertAdjacentHTML('beforeend', "<div id='addonProperties'><div id='addonPropertiesVersion' value='4.0.1'></div></div>");
    expect(s.version()).toBe('4.0.1');
  });
  it('reads the answer of Chrome (an object) and of Firefox (a text)', async () => {
    const s = new UsbSigner();
    const asked = answer('signFileHashResDone', { hash: 'SIGNED' });
    expect(await s.sign('H')).toBe('SIGNED');
    expect(asked).toEqual([{ hash: 'H' }]);
    answer('signFileHashResDone', 'CERT');
    expect(await s.certificate()).toBe('CERT');
  });
  it('stops when the user cancels', async () => {
    answer('signFileHashCancel', 'CANCEL');
    await expect(new UsbSigner().sign('H')).rejects.toBeInstanceOf(SigningCancelled);
  });
});
