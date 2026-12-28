import { Injectable } from '@angular/core';

/** The user closed the window of the token, or the extension gave up. */
export class SigningCancelled extends Error {
  constructor() {
    super('Η υπογραφή ακυρώθηκε στο παράθυρο του token.');
  }
}

/** Time to find the token and type its PIN. */
const TIMEOUT = 5 * 60_000;

/**
 * The browser extension «Docutracks Signer», which signs with a USB token. It runs in every page,
 * leaves its version in `#addonPropertiesVersion`, and talks through events of the document, as in UiSign.js:
 * `signFileHash` asks, `signFileHashResDone` answers, `signFileHashCancel` ends. Chrome (and Edge)
 * signs a hash at once; Firefox first gives the certificate the user picked.
 */
@Injectable({ providedIn: 'root' })
export class UsbSigner {
  readonly isFirefox = /firefox/i.test(navigator.userAgent);
  readonly isMac = /mac/i.test(navigator.userAgent);

  /** Version of the extension, or null when it is not there. */
  version(): string | null {
    return document.querySelector('#addonProperties #addonPropertiesVersion')?.getAttribute('value') ?? null;
  }

  certificate(): Promise<string> {
    return this.ask({ actionName: 'signDocumentHash', certificate: 'none', hash: 'none' }, 'certificate');
  }

  sign(hash: string, certificate?: string | null): Promise<string> {
    return this.ask(this.isFirefox ? { actionName: 'signDocumentHash', certificate, hash } : { hash }, 'hash');
  }

  private ask(detail: object, answer: 'certificate' | 'hash'): Promise<string> {
    return new Promise((resolve, reject) => {
      const end = () => {
        clearTimeout(timer);
        window.removeEventListener('signFileHashResDone', done);
        window.removeEventListener('signFileHashCancel', cancel);
      };
      const done = (e: Event) => {
        end();
        // Firefox answers with the text itself, Chrome with an object.
        const d = (e as CustomEvent<string | Record<string, string>>).detail;
        const text = typeof d === 'string' ? d : (d?.[answer] ?? d?.['hash'] ?? '');
        if (text) resolve(text);
        else reject(new Error('Το πρόσθετο δεν έδωσε απάντηση.'));
      };
      const cancel = () => {
        end();
        reject(new SigningCancelled());
      };
      const timer = setTimeout(() => {
        end();
        reject(new Error('Το token δεν απάντησε. Ελέγξτε ότι είναι συνδεδεμένο και δοκιμάστε ξανά.'));
      }, TIMEOUT);
      window.addEventListener('signFileHashResDone', done);
      window.addEventListener('signFileHashCancel', cancel);
      document.documentElement.dispatchEvent(new CustomEvent('signFileHash', { bubbles: true, cancelable: true, detail }));
    });
  }
}
