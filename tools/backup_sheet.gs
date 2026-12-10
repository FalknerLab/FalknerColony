/**
 * Falkner Colony: nightly private backups of the colony Google Sheet.
 *
 * Runs in the Sheet OWNER's Google account, as a standalone Apps Script project.
 * Editors (members of the lab's Google Group) can't see or change the backups.
 *
 * Setup (once, signed in as the owner):
 *   1. Go to https://script.google.com and create a New project. Name it "Falkner Colony backup".
 *   2. Replace the contents of Code.gs with this file and save it.
 *   3. Open Project Settings (the gear icon):
 *        - Set the time zone to America/New_York.
 *        - Under Script properties, add SOURCE_ID = the colony Sheet's ID (the long
 *          part of its URL between /d/ and /edit).
 *   4. In the editor, pick the function `setup` and click Run. Approve the Drive
 *      permission prompt. `setup` creates the backup folder, makes the first backup
 *      and schedules a nightly run around 2 am.
 *   5. Optional: if you want the backups in an existing folder, add a script
 *      property BACKUP_FOLDER_ID before running `setup`.
 *
 * Running `setup` again is safe: it reuses the folder and replaces the old trigger.
 * If a nightly run fails, Apps Script emails the owner.
 *
 * Restore: see docs/FRAMEWORK.md §3 "Backups". Don't replace the live file with a
 * backup copy: that changes the Sheet ID, and every user would have to pick the
 * Sheet again. Copy the tab values back into the live Sheet instead.
 *
 * Don't commit real IDs to this file. They belong in Script properties.
 */

const PREFIX = 'Colony backup ';
const FOLDER_NAME = 'Falkner Colony backups (owner only)';
const KEEP_ALL_DAYS = 30;       // keep every copy this many days
const KEEP_MONTHLY_MONTHS = 24; // then the oldest copy of each month this many months
const RUN_AT_HOUR = 2;          // local hour (script time zone) for the nightly run

function setup() {
  const props = PropertiesService.getScriptProperties();
  const sourceId = props.getProperty('SOURCE_ID');
  if (!sourceId) {
    throw new Error('Add the script property SOURCE_ID (the colony Sheet ID) in Project Settings first.');
  }
  const source = DriveApp.getFileById(sourceId); // fails here if this account can't open it
  const owner = source.getOwner();
  const me = Session.getEffectiveUser().getEmail();
  if (owner && owner.getEmail() !== me) {
    console.warn('You are not the Sheet owner (' + owner.getEmail() + '). Backups will live in ' +
                 me + "'s Drive and stop if that account loses access.");
  }

  let folderId = props.getProperty('BACKUP_FOLDER_ID');
  if (!folderId) {
    const folder = DriveApp.createFolder(FOLDER_NAME);
    folderId = folder.getId();
    props.setProperty('BACKUP_FOLDER_ID', folderId);
  }
  makePrivate_(DriveApp.getFolderById(folderId));

  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'backup')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('backup').timeBased().everyDays(1).atHour(RUN_AT_HOUR).create();

  backup();
  console.log('Set up. Backups go to: ' + DriveApp.getFolderById(folderId).getUrl());
}

function backup() {
  const props = PropertiesService.getScriptProperties();
  const source = DriveApp.getFileById(props.getProperty('SOURCE_ID'));
  const folder = DriveApp.getFolderById(props.getProperty('BACKUP_FOLDER_ID'));
  const tz = Session.getScriptTimeZone();
  const now = new Date();

  const copies = listBackups_(folder); // newest first
  if (copies.length && source.getLastUpdated() <= copies[0].getDateCreated()) {
    console.log('Sheet unchanged since the last backup; no new copy.');
  } else {
    const name = PREFIX + Utilities.formatDate(now, tz, 'yyyy-MM-dd HHmm');
    const copy = source.makeCopy(name, folder);
    makePrivate_(copy);
    console.log('Backed up to ' + name);
  }

  prune_(folder, now, tz);
}

/** Backup copies in the folder, newest first. */
function listBackups_(folder) {
  const out = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName().indexOf(PREFIX) === 0 && !f.isTrashed()) out.push(f);
  }
  return out.sort((a, b) => b.getDateCreated() - a.getDateCreated());
}

/**
 * Keep every copy for KEEP_ALL_DAYS days. Past that, keep only the oldest copy of
 * each calendar month, for KEEP_MONTHLY_MONTHS months. Trash the rest (Drive keeps
 * trashed files another 30 days).
 */
function prune_(folder, now, tz) {
  const DAY = 24 * 60 * 60 * 1000;
  const oldestFirst = listBackups_(folder).reverse();
  const seenMonths = {};
  const thisMonth = monthIndex_(now, tz);

  oldestFirst.forEach(f => {
    const created = f.getDateCreated();
    const month = monthIndex_(created, tz);
    const firstOfMonth = !seenMonths[month];
    seenMonths[month] = true;

    if (now - created <= KEEP_ALL_DAYS * DAY) return;
    if (firstOfMonth && thisMonth - month < KEEP_MONTHLY_MONTHS) return;
    f.setTrashed(true);
    console.log('Trashed old backup ' + f.getName());
  });
}

function monthIndex_(date, tz) {
  const [y, m] = Utilities.formatDate(date, tz, 'yyyy-MM').split('-').map(Number);
  return y * 12 + (m - 1);
}

/** Turn off link sharing so only the owner (and anyone added by name) can open it. */
function makePrivate_(item) {
  try {
    item.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  } catch (e) {
    console.warn('Could not set ' + item.getName() + ' to private: ' + e);
  }
}
