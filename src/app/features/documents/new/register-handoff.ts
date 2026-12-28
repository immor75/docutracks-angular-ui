import { Injectable } from '@angular/core';
import { UploadedFile } from '../../../core/documents-models';

/** What another page gives to «Νέο έγγραφο»: files already uploaded, and a personal folder for the new document. */
export interface RegisterHandoff {
  title: string;
  main: UploadedFile;
  attachments: UploadedFile[];
  folder: { id: number; name: string } | null;
}

/**
 * Kept in memory under a number that goes in the URL (`&files=<number>`), so a later «Νέο έγγραφο» does not
 * find the files of an earlier one. After a reload of the page they are gone and the form opens empty.
 */
@Injectable({ providedIn: 'root' })
export class RegisterHandoffs {
  private readonly kept = new Map<number, RegisterHandoff>();
  private seq = 0;

  put(h: RegisterHandoff): number {
    this.kept.set(++this.seq, h);
    return this.seq;
  }
  get(id: number): RegisterHandoff | null {
    return this.kept.get(id) ?? null;
  }
  done(id: number): void {
    this.kept.delete(id);
  }
}
