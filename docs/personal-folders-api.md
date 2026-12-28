# Personal folders API: συμβόλαια

Οι κλήσεις της ενότητας «Ο φάκελός μου» (`/personal`). Τις υλοποιεί το `docutracks-api` (`src/Docutracks.Api/PersonalFolders`) πάνω στα δεδομένα του κλασικού PersonalFoldersModule: οι φάκελοι είναι οι ίδιοι και στα δύο περιβάλλοντα. Ο client βρίσκεται στο `src/app/core/personal-api.ts` και το mock στο `mock/personal.mjs`.

Βάση: `/services/v2/personal-folders/` στον client, `/api/v2/personal-folders/` στον server. Απαντήσεις στον φάκελο `Success` / `Payload` / `ErrorInfo`, όπως στα έγγραφα ([documents-api.md](documents-api.md)). Κάθε κλήση έχει `GroupId`, την υπηρεσία του χρήστη. Τα κενά πεδία μπορεί να λείπουν από την απάντηση.

## Αναγνώσεις

| Κλήση | `Payload` |
| --- | --- |
| `GET tree?GroupId` | `{ Folders: [Folder], CanCreate, CanCreateCentral }` |
| `GET {id}/items?GroupId` | `{ Documents: [Document], Files: [{ Id, FolderId, Name, Date }], Truncated }` |
| `GET search?GroupId&Text` | το ίδιο, για έγγραφα όλων των φακέλων που βλέπει ο χρήστης· όλες οι λέξεις στον τίτλο ή στο πρωτόκολλο |
| `GET {id}/share?GroupId` | `[{ Id, DisplayName }]`: οι χρήστες με πρόσβαση |

- **Folder:** `{ Id, ParentId, Root, Name, Modified, Count, Shared, Owner, CanEdit, CanDelete, CanShare }`. `Root`: `personal`, `shared` ή `central`. `ParentId` κενό: στο πρώτο επίπεδο, ή ο γονικός δεν είναι ορατός στον χρήστη. `Count`: τα έγγραφα που βρίσκονται απευθείας μέσα του.
- **Document:** `{ FolderId, CopyId, DocumentId, GroupId, Type, Title, ProtocolText, Date }`. Αρχειοθετείται το αντίγραφο (`CopyId`). Με το `GroupId` ανοίγει το έγγραφο.
- Επιστρέφονται έως 500 έγγραφα· αν υπάρχουν περισσότερα, `Truncated: true`.
- Το αρχείο ενός φακέλου κατεβαίνει από το υπάρχον `/services/folders/get-file-stream?IdFolderFile&FolderId`.

## Αλλαγές

| Κλήση | Σώμα | `Payload` |
| --- | --- | --- |
| `POST create` | `{ GroupId, Root, ParentId, Name }` | `{ Id }` |
| `POST rename` | `{ GroupId, Id, Name }` | `{ Id }` |
| `POST move` | `{ GroupId, Ids, ParentId }` (`null`: πρώτο επίπεδο) | `Change` |
| `POST delete` | `{ GroupId, Ids }` | `Change` |
| `POST documents/add`, `documents/remove` | `{ GroupId, FolderId, CopyIds }`. Η προσθήκη δέχεται και `DocumentIds`, για έγγραφο που μόλις καταχωρίστηκε: μπαίνει το αντίγραφο της υπηρεσίας | `Change` (με τα id των αντιγράφων) |
| `POST documents/move` | `{ GroupId, FolderId, TargetId, CopyIds }` | `Change` |
| `POST share` | `{ GroupId, Id, UserIds }`: όλη η λίστα, όποιος λείπει χάνει την πρόσβαση | `{ Id }` |

**Change:** `{ Done: [id], Failed: [{ Id, Reason }] }`. Όσα δεν γίνονται γράφουν τον λόγο και τα υπόλοιπα προχωρούν.

## Κανόνες

- **Αλλαγές σε φάκελο:** ο χειριστής του, ή όποιος έχει πρόσβαση με «Κοινή χρήση» στον ίδιο ή σε γονικό του. Στους κεντρικούς φακέλους μόνο διαχειριστές, όταν ισχύει η ρύθμιση `LimitCentralPersonalFoldersModificationToAdministrators`.
- **Διαγραφή:** ο δημιουργός. Διαγράφονται και οι υποφάκελοι, εφόσον τους δημιούργησε ο ίδιος. Τα έγγραφα βγαίνουν από τον φάκελο και δεν διαγράφονται.
- **Κοινή χρήση:** ο δημιουργός ή ο χειριστής, όχι σε κεντρικούς φακέλους.
- **Μετακίνηση φακέλου:** μέσα στην ίδια ενότητα (`Root`), όχι μέσα στον εαυτό του.
- **Ονόματα:** έως 250 χαρακτήρες, μοναδικά στο ίδιο επίπεδο.
- **Έγγραφα:** κάθε έγγραφο μπαίνει μία φορά σε έναν φάκελο, όποιο αντίγραφο κι αν επιλεγεί. Μπορεί να βρίσκεται σε πολλούς φακέλους.

## Αρχεία του υπολογιστή

«Ο υπολογιστής μου» δεν έχει δικό του endpoint. Ο browser διαβάζει τους φακέλους που συνδέει ο χρήστης (File System Access API, Chrome και Edge, μόνο με https ή localhost) και τους θυμάται σε IndexedDB, ανά χρήστη. Σε Firefox και Safari ο φάκελος μένει μέχρι να κλείσει η σελίδα. Κανένα όνομα και κανένα αρχείο δεν φεύγει από τον υπολογιστή πριν την «Καταχώριση στο ΣΗΔΕ».

- **Νέο έγγραφο:** `POST /documents/files` για κάθε αρχείο και μετά η φόρμα `/documents/new`, με τους τύπους του `new-types`. Μετά την καταχώριση, `documents/add` με `DocumentIds` αν επιλέχθηκε φάκελος.
- **Συνημμένο σε υπάρχον:** `GET {id}/edit-form`, προσθήκη στα πεδία συνημμένων και `POST {id}/edit`. Αν το έγγραφο ή τα συνημμένα του δεν αλλάζουν, ο λόγος φαίνεται στο παράθυρο.
