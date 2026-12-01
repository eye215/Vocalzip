// Invented practice data for the double-entry (겹침) tests: G2 typed + goal, G1 timer + recording, imported rows, and
// ordinary days that must give no suggestion. No real user data.
const D24 = '2026-11-24', D25 = '2026-11-25', D20 = '2026-11-20';
const AUTO25 = 'rec-time:' + D25 + ':song-oom';
const at = (date, h, m = 0) => { const [y, mo, d] = date.split('-').map(Number); return new Date(y, mo - 1, d, h, m).getTime(); };
const row = (id, date, minutes, extra = {}) => ({id, date, minutes, manualMinutes:minutes, practiceTimeSource:'manual', mediaSeconds:0, mediaIds:[], practiceMode:'song',
  technique:[], songId:'song-oom', categoryId:'', categoryLabel:'', detail:'', detail2:'', recommendationSource:'', recommendationSourceId:'', rating:0, memo:'',
  completed:[], assignmentReps:{}, assignmentNotes:{}, created:at(date, 10), ...extra});
const songs = [{id:'song-oom', title:'On My Own'}, {id:'song-moment', title:'This Is the Moment'}];
const base = (practices, more = {}) => ({categories:[], songs:JSON.parse(JSON.stringify(songs)), lessons:[], assignments:[], performances:[], comparisonReports:[],
  dailyGoals:[], practicePlans:[], practices, ...more});
/** G2: typed 20 (m-oom-24a) + the same song's goal record 20 (same recording). */
const goalRow = (date, goalId, minutes, extra = {}) => row('goal:' + goalId, date, minutes, {practiceTimeSource:'goal', goalId, goalSource:'personal', memo:'[목표] On My Own 2절', ...extra});
const g2 = (date = D24) => base([
  row('p-oom-typed', date, 20, {mediaIds:['m-oom-24a']}),
  goalRow(date, 'g-oom', 20, {mediaIds:['m-oom-24a'], performedAt:at(date, 11), created:at(date, 11)})
], {dailyGoals:[{id:'g-oom', date, title:'On My Own 2절', songId:'song-oom', source:'personal', sourceId:'', completed:true, order:0, performance:{minutes:20, mediaIds:['m-oom-24a'], at:at(date, 11)}}]});
/** G1: free timer 30 (트레이닝, no recording, stopped 20:30) + On My Own take of 5 min at 20:10 → automatic row 5. */
const timerRow = (date, minutes, extra = {}) => row('p-timer', date, minutes, {practiceMode:'training', songId:'', freeTimer:true, created:at(date, 20, 30), ...extra});
const autoRow = (date, minutes, mediaIds) => ({id:'rec-time:' + date + ':song-oom', date, songId:'song-oom', minutes, manualMinutes:minutes, practiceTimeSource:'recording',
  practiceMode:'song', mediaIds, technique:[], memo:'', categoryLabel:'곡 녹음', created:at(date, 20, 11), updatedAt:at(date, 20, 11)});
const g1 = (date = D25) => base([timerRow(date, 30), autoRow(date, 5, ['m-oom-25a'])]);
const g1Recordings = (date = D25) => [{id:'m-oom-25a', songId:'song-oom', date, seconds:290, created:at(date, 20, 10)}];
/** Imports: typed 25 (no recording) + two imported files of the same song (시간 미입력, 0). */
const importRow = (id, date, mediaId) => row(id, date, 0, {practiceTimeSource:'unconfirmed', mediaIds:[mediaId], memo:'가져온 녹음', created:at(date, 21)});
const imports = (date = D20) => base([row('p-oom-20', date, 25), importRow('imp-a', date, 'm-imp-a'), importRow('imp-b', date, 'm-imp-b')]);
const importRecordings = (date = D20) => [{id:'m-imp-a', songId:'song-oom', date, seconds:200}, {id:'m-imp-b', songId:'song-oom', date, seconds:150}];
/** Ordinary days: none of them is a double entry. */
const normal = () => ({
  'one typed row': base([row('a', D24, 20, {mediaIds:['m1']})]),
  'two songs same day': base([row('a', D24, 20), row('b', D24, 15, {songId:'song-moment'})]),
  'goal for another song': base([row('a', D24, 20), goalRow(D24, 'g2', 10, {songId:'song-moment'})]),
  'goal without time + typed': base([row('a', D24, 20), goalRow(D24, 'g3', 0, {manualMinutes:0, minutes:0})]),
  'typed rows on different days': base([row('a', D24, 20), row('b', D25, 20)]),
  'automatic row alone': base([autoRow(D25, 5, ['m1'])]),
  'automatic row + typed training (category chosen)': base([row('t', D25, 30, {practiceMode:'training', songId:'', categoryId:'c', categoryLabel:'호흡', detail:'립트릴'}), autoRow(D25, 5, ['m1'])]),
  'timer alone': base([timerRow(D25, 30)]),
  'timer + typed song row': base([timerRow(D25, 30), row('s', D25, 10)]),
  'imported rows alone': base([importRow('i1', D20, 'm1'), importRow('i2', D20, 'm2')]),
  'imported row + another song': base([importRow('i1', D20, 'm1'), row('a', D20, 25, {songId:'song-moment'})]),
  'one set run with two steps of a song sharing a take': base([row('s1', D24, 5, {practiceTimeSource:'practice-set', practiceSetId:'run1', mediaIds:['m1']}), row('s2', D24, 5, {practiceTimeSource:'practice-set', practiceSetId:'run1', mediaIds:['m1']})]),
  'voice check + typed': base([row('v', D24, 0.5, {practiceTimeSource:'voice-check', practiceMode:'training', songId:'', voiceCheck:{selfRating:4}}), row('a', D24, 20)]),
  'deleted goal row': {...g2(), deleted:{practices:['goal:g-oom']}},
  'merged already': (() => { const d = g2(); Object.assign(d.practices[0], {manualMinutes:0, mergedInto:'goal:g-oom', mergedFrom:{manualMinutes:20, minutes:20, practiceTimeSource:'manual', at:1}}); return d; })()
});
module.exports = {D24, D25, D20, AUTO25, at, row, base, goalRow, g2, g1, g1Recordings, imports, importRecordings, timerRow, autoRow, importRow, normal};
