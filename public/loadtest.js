/* Performa module, Load test tab: many simulated users send HTTP requests (pages and API calls) to one
 * site for a few minutes; the server measures requests per second, response times, APDEX and errors,
 * second by second and per request (server/loadtest.js). The form follows JMeter: a thread group (users,
 * ramp-up, loops) and HTTP requests in order (public/scenario.js), or a list of many URLs. Drawn inside the Performa module (public/perf.js). */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, serverFetch, historyList, hostOf } from './dom.js';
import { loadAuth, startExtras, usesLogins } from './logins.js';
import { explainVerdict } from './load-verdict.js';
import { readJmx, csvWithHeader } from './jmx.js';
import { requestEditor, dataEditor, trial, panel, scenarioState, scenarioBody, scenarioCount, fullUrl, newStep, openSample, failText, stepTitle, okChip, testData, setTestData } from './scenario.js';

addStrings({
  en: {
    'lt.jmx.lead': 'Already have a JMeter test plan? Choose the .jmx file, together with its CSV file if it has one, or drop them here.',
    'lt.jmx.pick': 'Import .jmx',
    'lt.jmx.done': ({ name, n }) => `Read from ${name}: ${n} request${n === 1 ? '' : 's'}. Check the form, then try it with 1 user.`,
    'lt.jmx.notes': 'To check, or not taken over',
    'lt.jmx.clean': 'Everything in the plan was taken over.',
    'lt.jmx.undo': 'Undo',
    'lt.jmx.close': 'Close',
    'lt.jmx.undone': 'The form is back as it was.',
    'lt.jmx.err.noFile': 'Choose a .jmx file (a CSV file can come with it).',
    'lt.jmx.err.tooBig': ({ mb }) => `This file is too big: at most ${mb} MB.`,
    'lt.jmx.err.notXml': 'This file cannot be read: it is not a complete .jmx file.',
    'lt.jmx.err.notJmx': 'This is not a JMeter test plan (.jmx).',
    'lt.jmx.err.noRequests': 'There is no enabled Thread Group with an HTTP Request in this plan.',
    'lt.jmx.clamped': ({ what, from, to }) => `${what}: ${from} in the plan, set to ${to}, the nearest this tool allows.`,
    'lt.jmx.threads': 'The number of users could not be read: fill it in yourself.',
    'lt.jmx.forever': 'The plan has no end (Infinite without a duration): set the duration yourself.',
    'lt.jmx.lifetime': ({ s }) => `The plan also stops after ${s} seconds. Here it ends when the loops are done; tick Infinite to use a duration.`,
    'lt.jmx.delay': 'Startup delay is not used: the test starts at once.',
    'lt.jmx.stopOnError': 'Stop Thread / Stop Test after an error is not available: a user starts its next loop instead.',
    'lt.jmx.groups': ({ used, others }) => `Only the Thread Group "${used}" was read. Import the plan again with the others enabled one at a time: ${others}.`,
    'lt.jmx.setup': 'setUp and tearDown Thread Groups were left out.',
    'lt.jmx.noSite': ({ names }) => `No server name in: ${names}. Write the full URL in the first request.`,
    'lt.jmx.siteVar': ({ names }) => `The server name comes from ${names}. Write it out: a variable cannot change the site here.`,
    'lt.jmx.otherSite': ({ names }) => `Requests to another site were left out, as one test puts load on one site: ${names}.`,
    'lt.jmx.tooManySteps': ({ n, max }) => `The plan has ${n} requests; only the first ${max} were taken.`,
    'lt.jmx.writes': ({ max }) => `More than ${max} requests change data (POST, PUT, PATCH, DELETE): remove some before starting.`,
    'lt.jmx.method': ({ names }) => `Method not supported, left out: ${names}.`,
    'lt.jmx.getBody': ({ names }) => `A GET request is sent without Body Data: ${names}.`,
    'lt.jmx.files': ({ names }) => `Files Upload is not supported; the request is sent without its file: ${names}.`,
    'lt.jmx.multipart': ({ names }) => `multipart/form-data is sent as an ordinary form: ${names}.`,
    'lt.jmx.controller': ({ names }) => `The conditions and repeats of these controllers are not used; the requests in them are sent once in every loop: ${names}.`,
    'lt.jmx.include': ({ names }) => `Requests from another part or file of the plan were not read: ${names}.`,
    'lt.jmx.unsupported': ({ names }) => `Not supported, left out: ${names}.`,
    'lt.jmx.tooManyRows': ({ names }) => `More than 5 values to take or checks, only the first 5 were kept: ${names}.`,
    'lt.jmx.match': 'Match No. other than 0 (random) and 1 (first) becomes "first".',
    'lt.jmx.pause': 'The timers differ per request. Here one pause applies to all of them: the average.',
    'lt.jmx.cookies': 'Cookies written in the Cookie Manager were not taken over. Each user does keep the cookies the site sets.',
    'lt.jmx.auth': 'The HTTP Authorization Manager was not taken over: fill in that password in the Login menu.',
    'lt.jmx.property': ({ names }) => `Values from the JMeter command line (__P) use their default: ${names}.`,
    'lt.jmx.unknownFunction': ({ names }) => `JMeter functions this tool does not know, replace them: ${names}.`,
    'lt.jmx.unknownVar': ({ names }) => `Variables without a value: ${names}. Take them from a response, use a CSV column, or write the value.`,
    'lt.jmx.csvNeeded': ({ file, columns }) => `The plan reads test data from ${file}. Choose that file too: import the .jmx and the CSV together${columns ? `, or add a first row with the column names (${columns}) and choose it under Test data` : ', or choose it under Test data'}.`,
    'lt.jmx.csvOther': ({ file, name }) => `The plan asks for ${file}; ${name} was used.`,
    'lt.jmx.csvMore': ({ used }) => `The plan has several CSV files; only ${used} can be used.`,
    'lt.jmx.csvMark': ({ mark }) => `The columns in the CSV file are separated by "${mark}": save it with commas, semicolons or tabs and choose it under Test data.`,
    'lt.group': 'Users',
    'lt.what': 'HTTP Request',
    'lt.kind.requests': 'Requests',
    'lt.listLead': 'One URL per line, or read them from a sitemap. Each user opens all of them in one loop.',
    'lt.writesWarn': 'POST, PUT, PATCH and DELETE requests are sent for real, by every user, in every loop: use test accounts and a test environment, never a live site with real orders or emails.',
    'lt.rampSec': 'Ramp-up (seconds)',
    'lt.rampSecTitle': 'The users join one by one over this time. 0: all at once.',
    'lt.loops': 'Loops (loop count)',
    'lt.loopsTitle': 'How many times each user sends all the requests.',
    'lt.durationSec': 'Duration (seconds)',
    'lt.durationSecTitle': 'The users go on until this time is up.',
    'lt.pauseSec': 'Pause (seconds)',
    'lt.pauseSecTitle': 'How long a user waits between two requests (± 50 %), like a visitor reading a page. 0: no pause, as JMeter without a timer.',
    'lt.infinite': 'Repeat for a set time instead (Infinite)',
    'lt.planLoops': ({ users, rampSec, loops, total }) => `${users} user${users === 1 ? ' joins' : 's join'} ${rampSec && users > 1 ? `over ${rampSec} s` : 'at once'}, ${loops} loop${loops === 1 ? '' : 's'}${users > 1 ? ' each' : ''}${total ? `: ${total} request${total === 1 ? '' : 's'} in total` : ''}.`,
    'lt.planTime': ({ users, rampSec, durationSec }) => `${users} user${users === 1 ? ' joins' : 's join'} ${rampSec && users > 1 ? `over ${rampSec} s` : 'at once'}, then repeat${users === 1 ? 's' : ''} until ${durationSec} s have passed.`,
    'lt.badNumber': ({ name, lo, hi }) => `${name}: enter ${lo} to ${hi}.`,
    'lt.needUrl': 'Enter a URL first.',
    'lt.needConsent': 'Tick the permission above to start.',
    'lt.runningLoops': ({ done, total, s, users }) => `Running… ${done} / ${total} loops · ${s} s · ${users} users`,
    'lt.nLoops': ({ n }) => `${n} loop${n === 1 ? '' : 's'}`,
    'lt.timeUp': ({ done, total, min }) => `Ended at the limit of ${min} minutes: ${done} of ${total} loops done.`,
    'lt.chart.short': 'Over in less than 3 seconds: nothing to draw second by second. Add loops or users for a chart.',
    'err.load_bad_loops': ({ max }) => `Between 1 and ${max} loops.`,
    'lt.lead': 'Many users open your site at the same time, as with JMeter. A page counts as one request: its images and scripts are not fetched.',
    'lt.kind.list': 'Many URLs',
    'lt.users': 'Number of users (threads)',
    'lt.usersTitle': 'Simulated users at the same time. Each sends a request, waits for the answer, pauses and sends the next one.',
    'lt.sec': ({ n }) => `${n} s`,
    'lt.min': ({ n }) => `${n} min`,
    'lt.pass': 'Pass criteria',
    'lt.passSec': 'Response time at most (seconds)',
    'lt.passSecTitle': 'The test passes when 95 % of the requests are answered within this time (p95).',
    'lt.passErrorPct': 'Failed requests at most (%)',
    'lt.passErrorPctTitle': 'The share of requests that may fail. 0: not a single one.',
    'err.load_bad_criteria': ({ p95, errors }) => `Pass criteria: response time 0.1 to ${p95} seconds, failed requests 0 to ${errors} %.`,
    'lt.passIf': ({ p95, errors }) => `Passes when 95 % of the requests are answered within ${p95} and ${errors === '0' ? 'none of them fails' : `at most ${errors} % fail`}.`,
    'lt.stat.apdexTitle': 'APDEX: a response within T is satisfying, within 3 × T tolerable, slower or failed is frustrating. APDEX = (satisfying + tolerable / 2) / all requests, from 0 (bad) to 1 (all fast). JMeter uses T = 500 ms.',
    'lt.limits': ({ users, min, rate, p95 }) => `At most ${users} users and ${min} minutes. The test stops by itself when more than ${rate} % of the requests fail or p95 is over ${p95} s.`,
    'lt.consent': 'I may put load on this server (a staging server, or a client server with permission). A load test can slow the site down for everyone using it.',
    'lt.start': 'Start load test',
    'lt.starting': 'Starting…',
    'lt.running': ({ s, total, users }) => `Running… ${s} / ${total} s · ${users} users`,
    'lt.done': 'Done',
    'lt.cancelled': 'Stopped by the tester',
    'lt.stop.error_rate': ({ rate }) => `Stopped by itself: ${rate} % of the requests failed`,
    'lt.stop.slow': ({ p95 }) => `Stopped by itself: p95 reached ${(p95 / 1000).toFixed(1)} s`,
    'lt.stop.stalled': ({ s }) => `Stopped by itself: no answer for ${s} s`,
    'lt.stop.gave_up': ({ tries }) => `Stopped by itself: no user got through the "once per user" requests (log in) in ${tries} tries`,
    'lt.gaveUp': ({ n, total, tries, list }) => `${n} of ${total} users stopped after ${tries} tries: their "once per user" requests (such as logging in) kept failing, so the load was lower than asked. Check the test accounts of user ${list}.`,
    'lt.stop.internal': 'The test failed on the QA server',
    'lt.meta': ({ origin, users, duration, time }) => `${origin} · ${users} users · ${duration} · ${time}`,
    'lt.new': 'New load test',
    'lt.hint.blocked': 'Many 403 / 429 answers: a firewall or CDN (Cloudflare, Akamai) probably blocked the load, not the site itself. Ask for the QA server\'s IP or the user agent "WEBARQ-QA-LoadTest" to be allowed, or test the origin server directly.',
    'lt.hint.unavailable': 'Many 503 answers: the server (or its load balancer) refused work because it was overloaded.',
    'lt.verdict.pass': 'PASSED',
    'lt.verdict.fail': 'NOT PASSED',
    'lt.why.title.pass': 'Every request was answered, and fast enough',
    'lt.why.title.passSome': 'Fast enough, and almost no request failed',
    'lt.why.title.slowOnly': 'Every request was answered, but too slowly',
    'lt.why.title.slow': 'The site answers too slowly',
    'lt.why.title.errors': 'Too many requests failed',
    'lt.why.title.both': 'Too slow, and too many requests failed',
    'lt.why.title.none': 'No request was answered',
    'lt.why.title.stopped': 'The test stopped by itself before the end, to protect the site',
    'lt.why.title.internal': 'The test broke off because of a problem on the QA server, not on this site',
    'lt.why.title.other': 'A pass criterion was not met',
    'lt.why.facts': 'What happened',
    'lt.why.advice': 'What you can do',
    'lt.why.allAnswered': ({ n }) => `The test itself went well: all ${n} requests were answered without an error. It did not pass only because the answers took too long.`,
    'lt.why.over': ({ list, more }) => `Over the limit: ${list}${more ? ` and ${more} more` : ''}.`,
    'lt.why.always': ({ name, min }) => `Even the fastest answer to ${name} took ${min}: it was slow in every request, not just now and then.`,
    'lt.why.topError': ({ what, where, n, errors }) => `Most common error: ${what} in ${where}, ${n} of ${errors} errors. All of them are in the Errors table below.`,
    'lt.why.slow': 'Ask the developer to check page caching, database queries and the load on the server. The time runs until the HTML or API answer has arrived, without images and scripts; the network between the QA server and the site is part of it.',
    'lt.why.server': 'The server failed while making the page. Ask the developer to look in the application log at the time of this test.',
    'lt.why.notFound': 'The page was not found. Check the URL of that request.',
    'lt.why.login': 'The server asks for a login or the session has expired. Check the test account, the Login menu and the order of the requests.',
    'lt.why.blocked': 'The server or its firewall refused the requests. Ask for the QA server to be allowed, then run the test again.',
    'lt.why.refused': 'The server did not accept the request. Check the method, parameters, headers and body.',
    'lt.why.check': 'There was an answer, but not the one asked for under Check response or Take values. Click a failed request under Sample requests to see the answer.',
    'lt.why.timeout': 'The server did not answer in time. Try again with fewer users to find out how many it can take.',
    'lt.why.network': 'The connection failed before there was an answer. Check that the site is up and can be reached from the QA server.',
    'lt.why.few': ({ n }) => `This test had only ${n} request${n === 1 ? '' : 's'}, so one slow answer decides the result. Run it again with more loops, for example 10, to be more certain.`,
    'lt.verdict.sofar': 'so far',
    'lt.verdict.partial': 'stopped before the end',
    'lt.check.p95': ({ value, limit, times }) => `Response time: 95 % of the requests answered within ${value}, limit ${limit}${times ? ` (${times}× the limit)` : ''}`,
    'lt.check.errors': ({ value, limit }) => `Failed requests: ${value}, limit ${limit}`,
    'lt.check.apdex': ({ value, limit }) => `APDEX ${value} (≥ ${limit})`,
    'lt.check.noP95': 'Response time: no answer to measure',
    'lt.check.stopped': 'The test ran to the end: no, it stopped by itself',
    'lt.stat.requests': 'requests',
    'lt.stat.rps': 'requests / second (average)',
    'lt.stat.p50': 'median response time (p50)',
    'lt.stat.p95': '95 % answered within (p95)',
    'lt.stat.p99': '99 % answered within (p99)',
    'lt.stat.errors': 'errors',
    'lt.stat.apdex': ({ t: ms }) => `APDEX (T = ${ms})`,
    'lt.chart.rps': 'Requests per second',
    'lt.chart.p95': 'Response time p95',
    'lt.chart.ok': 'Answered',
    'lt.chart.err': 'Errors',
    'lt.chart.empty': 'The first second is being measured…',
    'lt.tip': ({ t: s, users, requests, errors, p50, p95 }) => `Second ${s} · ${users} users\n${requests} requests · ${errors} errors\np50 ${p50} · p95 ${p95}`,
    'lt.aggregate': 'Per request (Aggregate Report)',
    'lt.col.url': 'Request',
    'lt.col.requests': 'Samples',
    'lt.col.errors': 'Errors',
    'lt.col.mean': 'Average',
    'lt.col.min': 'Min',
    'lt.col.max': 'Max',
    'lt.col.rps': '/ s',
    'lt.col.kbps': 'KB / s',
    'lt.col.codes': 'Answers',
    'lt.total': 'Total',
    'lt.once': 'once',
    'lt.iteration': 'One loop (all requests)',
    'lt.iterationTitle': 'All the requests of one user from first to last, without the pauses (JMeter: Transaction Controller). An error is a loop with a failed request.',
    'lt.errors': 'Errors',
    'lt.errCol.type': 'Type of error',
    'lt.errCol.step': 'Request',
    'lt.errCol.count': 'Count',
    'lt.errCol.ofErrors': '% of errors',
    'lt.errCol.ofAll': '% of requests',
    'lt.samples': 'Requests to look at',
    'lt.samplesLead': 'The first good answer to each request and its first failures, with the request, the response and the values taken (JMeter: View Results Tree). Click one.',
    'lt.sampleCol.when': 'Second',
    'lt.sampleCol.user': 'User',
    'lt.history': 'Earlier load tests',
    'lt.noHistory': 'No earlier load tests on the server.',
    'lt.histItem': ({ users, s, p95, err }) => `${users} users · ${s} · p95 ${p95} · ${err} errors`,
    'lt.histVerdict.pass': 'passed',
    'lt.histVerdict.fail': 'not passed',
    'lt.histWhy.slow': 'too slow',
    'lt.histWhy.errors': 'errors',
    'lt.histWhy.stopped': 'stopped by itself',
    'lt.chart.limit': ({ limit }) => `limit ${limit}`,
    'lt.gone': 'This load test is no longer on the server: it was deleted or is past its keeping time.',
    'lt.done.toast': 'Load test finished.',
    'lt.stepPrefix': ({ n }) => `Request ${n}:`,
    'lt.err.timeout': 'timeout',
    'lt.err.reset': 'connection reset',
    'lt.err.refused': 'connection refused',
    'lt.err.dns': 'host not found',
    'lt.err.unreachable': 'host unreachable',
    'lt.err.tls': 'TLS / certificate error',
    'lt.err.bad_response': 'bad response',
    'lt.err.network': 'network error',
    'lt.err.bad_url': 'not a valid URL once the variables are filled in',
    'lt.err.other_host': 'the URL left the site once the variables were filled in',
    'lt.err.unsafe_url': 'a logout, delete or cart link: not sent',
    'lt.err.bad_request': 'the request could not be sent',
    'err.load_no_consent': 'Confirm that you may put load on this server.',
    'err.load_bad_method': ({ method }) => `${method} is not supported here.`,
    'err.load_bad_url': ({ url }) => `Not a valid URL: ${url}`,
    'err.load_unsafe_url': ({ url }) => `${url} looks like a logout, delete or cart link: it is not sent.`,
    'err.load_body_too_big': ({ kb }) => `A request body can be at most ${kb} KB.`,
    'err.load_no_requests': 'Enter at least one URL.',
    'err.load_too_many_requests': ({ max }) => `At most ${max} URLs in one load test.`,
    'err.load_too_many_writes': ({ max }) => `At most ${max} POST, PUT, PATCH or DELETE requests in one load test.`,
    'err.load_mixed_hosts': ({ origin }) => `All URLs must be on ${origin}: one load test puts load on one site.`,
    'err.load_too_many_users': ({ max }) => `Between 1 and ${max} users.`,
    'err.load_bad_duration': ({ max }) => `Between 10 and ${max} seconds.`,
    'err.load_busy': 'A load test is already running (maybe from another tester). Wait for it to finish.',
    'err.load_perf_running': 'A Lighthouse measurement is running: the two would skew each other. Wait for it to finish.',
    'err.load_gone': 'This load test is no longer on the server: it was deleted or is past its keeping time.',
    'err.load_no_steps': 'Add at least one request.',
    'err.load_too_many_steps': ({ max }) => `At most ${max} requests in order; for more pages use Many URLs.`,
    'err.load_no_origin': 'Write the full URL in the first request, e.g. https://staging.example.com/.',
    'err.load_step_no_url': 'enter a URL or a path such as /login.',
    'err.load_bad_var_name': ({ name }) => `“${name}” cannot be a variable name: letters, digits and _ only, starting with a letter.`,
    'err.load_bad_extract': ({ name }) => `${name}: enter what to take and where from.`,
    'err.load_bad_json_path': ({ path }) => `${path} is not a JSON path such as $.data.token (or a check such as $.status = ok).`,
    'err.load_bad_regex': ({ pattern }) => `${pattern} is not a valid regular expression.`,
    'err.load_too_many_extract': ({ max }) => `at most ${max} values to take.`,
    'err.load_too_many_asserts': ({ max }) => `at most ${max} checks.`,
    'err.load_bad_assert': ({ value }) => `“${value}” is not a valid check.`,
    'err.load_bad_status': ({ value }) => `“${value}” is not a list of status codes such as 200, 302 or 2xx.`,
    'err.load_unknown_function': ({ name }) => `\${${name}} is not a function this tool knows.`,
    'err.load_unknown_var': ({ name }) => `\${${name}} is not defined: add a CSV column or take a value with that name in one of the requests.`,
    'err.load_csv_too_big': ({ kb }) => `Test data can be at most ${kb} KB.`,
    'err.load_csv_empty': 'The CSV file needs a header row and at least one row of data.',
    'err.load_csv_too_many_columns': ({ max }) => `The CSV file can have at most ${max} columns.`,
    'err.load_csv_bad_column': ({ name }) => `The CSV column “${name}” cannot be a variable name (or appears twice): letters, digits and _ only, starting with a letter.`,
    'err.load_csv_too_many_rows': ({ max }) => `The CSV file can have at most ${max} rows.`,
    'err.load_try_busy': 'Other trial runs are going: try again in a few seconds.',
    'err.load_sample_gone': 'This request is not kept.',
  },
  id: {
    'lt.jmx.lead': 'Sudah punya test plan JMeter? Pilih file .jmx, bersama file CSV-nya bila ada, atau tarik ke sini.',
    'lt.jmx.pick': 'Import .jmx',
    'lt.jmx.done': ({ name, n }) => `Diambil dari ${name}: ${n} request. Periksa form ini, lalu coba dulu dengan 1 pengguna.`,
    'lt.jmx.notes': 'Perlu dicek, atau tidak ikut terbawa',
    'lt.jmx.clean': 'Semua isi test plan ikut terbawa.',
    'lt.jmx.undo': 'Urungkan',
    'lt.jmx.close': 'Tutup',
    'lt.jmx.undone': 'Form kembali seperti sebelumnya.',
    'lt.jmx.err.noFile': 'Pilih file .jmx (file CSV boleh ikut dipilih).',
    'lt.jmx.err.tooBig': ({ mb }) => `File ini terlalu besar: paling besar ${mb} MB.`,
    'lt.jmx.err.notXml': 'File ini tidak bisa dibaca: bukan file .jmx yang utuh.',
    'lt.jmx.err.notJmx': 'Ini bukan test plan JMeter (.jmx).',
    'lt.jmx.err.noRequests': 'Tidak ada Thread Group aktif yang berisi HTTP Request di test plan ini.',
    'lt.jmx.clamped': ({ what, from, to }) => `${what}: di test plan ${from}, diisi ${to}, angka terdekat yang diizinkan di sini.`,
    'lt.jmx.threads': 'Jumlah pengguna tidak bisa dibaca: isi sendiri.',
    'lt.jmx.forever': 'Test plan-nya tidak punya akhir (Infinite tanpa durasi): atur sendiri durasinya.',
    'lt.jmx.lifetime': ({ s }) => `Test plan-nya juga berhenti setelah ${s} detik. Di sini tes selesai setelah semua putaran; centang Infinite untuk memakai durasi.`,
    'lt.jmx.delay': 'Startup delay tidak dipakai: tes langsung mulai.',
    'lt.jmx.stopOnError': 'Stop Thread / Stop Test setelah error tidak tersedia: pengguna memulai putaran berikutnya.',
    'lt.jmx.groups': ({ used, others }) => `Hanya Thread Group "${used}" yang dibaca. Untuk yang lain, aktifkan satu per satu di JMeter lalu import lagi: ${others}.`,
    'lt.jmx.setup': 'setUp dan tearDown Thread Group tidak ikut.',
    'lt.jmx.noSite': ({ names }) => `Tidak ada nama server di: ${names}. Tulis URL lengkap di request pertama.`,
    'lt.jmx.siteVar': ({ names }) => `Nama server berasal dari ${names}. Tulis langsung: di sini variabel tidak bisa mengubah situs.`,
    'lt.jmx.otherSite': ({ names }) => `Request ke situs lain tidak ikut, karena satu tes membebani satu situs: ${names}.`,
    'lt.jmx.tooManySteps': ({ n, max }) => `Test plan-nya berisi ${n} request; hanya ${max} pertama yang diambil.`,
    'lt.jmx.writes': ({ max }) => `Lebih dari ${max} request mengubah data (POST, PUT, PATCH, DELETE): hapus sebagian sebelum mulai.`,
    'lt.jmx.method': ({ names }) => `Metode tidak didukung, tidak ikut: ${names}.`,
    'lt.jmx.getBody': ({ names }) => `Request GET dikirim tanpa Body Data: ${names}.`,
    'lt.jmx.files': ({ names }) => `Files Upload belum didukung; request dikirim tanpa filenya: ${names}.`,
    'lt.jmx.multipart': ({ names }) => `multipart/form-data dikirim sebagai form biasa: ${names}.`,
    'lt.jmx.controller': ({ names }) => `Syarat dan pengulangan dari controller ini tidak dipakai; request di dalamnya dikirim sekali di setiap putaran: ${names}.`,
    'lt.jmx.include': ({ names }) => `Request dari bagian atau file lain tidak terbaca: ${names}.`,
    'lt.jmx.unsupported': ({ names }) => `Belum didukung, tidak ikut: ${names}.`,
    'lt.jmx.tooManyRows': ({ names }) => `Lebih dari 5 nilai yang diambil atau cek, hanya 5 pertama yang dipakai: ${names}.`,
    'lt.jmx.match': 'Match No. selain 0 (acak) dan 1 (pertama) menjadi "pertama".',
    'lt.jmx.pause': 'Timer tiap request berbeda. Di sini satu jeda berlaku untuk semuanya: diisi rata-ratanya.',
    'lt.jmx.cookies': 'Cookie yang ditulis di Cookie Manager tidak ikut. Cookie dari situs tetap disimpan per pengguna.',
    'lt.jmx.auth': 'HTTP Authorization Manager tidak ikut: isi password itu di menu Login.',
    'lt.jmx.property': ({ names }) => `Nilai dari command line JMeter (__P) memakai bawaannya: ${names}.`,
    'lt.jmx.unknownFunction': ({ names }) => `Fungsi JMeter yang tidak dikenal di sini, ganti dulu: ${names}.`,
    'lt.jmx.unknownVar': ({ names }) => `Variabel yang belum punya nilai: ${names}. Ambil dari respons, pakai kolom CSV, atau tulis nilainya.`,
    'lt.jmx.csvNeeded': ({ file, columns }) => `Test plan ini membaca data uji dari ${file}. Pilih juga file itu: import .jmx bersama CSV-nya${columns ? `, atau tambahkan baris pertama berisi nama kolom (${columns}) lalu pilih di Data uji` : ', atau pilih di Data uji'}.`,
    'lt.jmx.csvOther': ({ file, name }) => `Test plan ini meminta ${file}; yang dipakai ${name}.`,
    'lt.jmx.csvMore': ({ used }) => `Test plan ini punya beberapa file CSV; hanya ${used} yang bisa dipakai.`,
    'lt.jmx.csvMark': ({ mark }) => `Kolom di file CSV dipisah dengan "${mark}": simpan dengan koma, titik koma, atau tab, lalu pilih di Data uji.`,
    'lt.group': 'Pengguna',
    'lt.what': 'HTTP Request',
    'lt.kind.requests': 'Request',
    'lt.listLead': 'Satu URL per baris, atau ambil dari sitemap. Dalam satu putaran, setiap pengguna membuka semuanya.',
    'lt.writesWarn': 'Request POST, PUT, PATCH, dan DELETE benar-benar dikirim, oleh setiap pengguna, di setiap putaran: pakai akun uji dan lingkungan uji, jangan situs live dengan pesanan atau email sungguhan.',
    'lt.rampSec': 'Ramp-up (detik)',
    'lt.rampSecTitle': 'Pengguna masuk satu per satu selama waktu ini. 0: semuanya sekaligus.',
    'lt.loops': 'Putaran (loop count)',
    'lt.loopsTitle': 'Berapa kali setiap pengguna mengirim semua request.',
    'lt.durationSec': 'Durasi (detik)',
    'lt.durationSecTitle': 'Pengguna terus mengulang sampai waktu ini habis.',
    'lt.pauseSec': 'Jeda (detik)',
    'lt.pauseSecTitle': 'Berapa lama pengguna menunggu di antara dua request (± 50 %), seperti pengunjung yang membaca halaman. 0: tanpa jeda, seperti JMeter tanpa timer.',
    'lt.infinite': 'Ulangi terus selama waktu tertentu (Infinite)',
    'lt.planLoops': ({ users, rampSec, loops, total }) => `${users} pengguna masuk ${rampSec && users > 1 ? `bertahap selama ${rampSec} detik` : 'sekaligus'}, ${users > 1 ? 'masing-masing ' : ''}${loops} putaran${total ? `: total ${total} request` : ''}.`,
    'lt.planTime': ({ users, rampSec, durationSec }) => `${users} pengguna masuk ${rampSec && users > 1 ? `bertahap selama ${rampSec} detik` : 'sekaligus'}, lalu mengulang terus sampai ${durationSec} detik.`,
    'lt.badNumber': ({ name, lo, hi }) => `${name}: isi ${lo} sampai ${hi}.`,
    'lt.needUrl': 'Isi URL dulu.',
    'lt.needConsent': 'Centang izin di atas untuk memulai.',
    'lt.runningLoops': ({ done, total, s, users }) => `Berjalan… ${done} / ${total} putaran · ${s} dtk · ${users} pengguna`,
    'lt.nLoops': ({ n }) => `${n} putaran`,
    'lt.timeUp': ({ done, total, min }) => `Berakhir di batas ${min} menit: ${done} dari ${total} putaran selesai.`,
    'lt.chart.short': 'Selesai dalam kurang dari 3 detik, jadi belum ada grafik per detik. Tambah putaran atau pengguna untuk melihat grafik.',
    'err.load_bad_loops': ({ max }) => `Antara 1 dan ${max} putaran.`,
    'lt.lead': 'Banyak pengguna membuka situs Anda sekaligus, seperti JMeter. Satu halaman dihitung satu request: gambar dan script-nya tidak ikut diambil.',
    'lt.kind.list': 'Banyak URL',
    'lt.users': 'Jumlah pengguna (threads)',
    'lt.usersTitle': 'Jumlah pengguna simulasi sekaligus. Masing-masing mengirim request, menunggu jawabannya, jeda, lalu mengirim request berikutnya.',
    'lt.sec': ({ n }) => `${n} dtk`,
    'lt.min': ({ n }) => `${n} mnt`,
    'lt.pass': 'Kriteria lulus',
    'lt.passSec': 'Waktu respons paling lama (detik)',
    'lt.passSecTitle': 'Tes lulus bila 95 % request dijawab dalam waktu ini (p95).',
    'lt.passErrorPct': 'Request gagal paling banyak (%)',
    'lt.passErrorPctTitle': 'Berapa persen request yang boleh gagal. 0: tidak boleh ada satu pun.',
    'err.load_bad_criteria': ({ p95, errors }) => `Kriteria lulus: waktu respons 0,1 sampai ${p95} detik, request gagal 0 sampai ${errors} %.`,
    'lt.passIf': ({ p95, errors }) => `Lulus bila 95 % request dijawab dalam ${p95} dan ${errors === '0' ? 'tidak ada yang gagal' : `paling banyak ${errors} % gagal`}.`,
    'lt.stat.apdexTitle': 'APDEX: respons dalam T memuaskan, dalam 3 × T masih bisa diterima, lebih lambat atau gagal membuat frustrasi. APDEX = (memuaskan + diterima / 2) / semua request, dari 0 (buruk) sampai 1 (semua cepat). JMeter memakai T = 500 ms.',
    'lt.limits': ({ users, min, rate, p95 }) => `Paling banyak ${users} pengguna dan ${min} menit. Tes berhenti sendiri bila lebih dari ${rate} % request gagal atau p95 lebih dari ${p95} detik.`,
    'lt.consent': 'Saya berwenang memberi beban pada server ini (server staging, atau server klien dengan izin). Load test bisa membuat situs lambat bagi semua penggunanya.',
    'lt.start': 'Mulai load test',
    'lt.starting': 'Memulai…',
    'lt.running': ({ s, total, users }) => `Berjalan… ${s} / ${total} dtk · ${users} pengguna`,
    'lt.done': 'Selesai',
    'lt.cancelled': 'Dihentikan tester',
    'lt.stop.error_rate': ({ rate }) => `Berhenti sendiri: ${rate} % request gagal`,
    'lt.stop.slow': ({ p95 }) => `Berhenti sendiri: p95 mencapai ${(p95 / 1000).toFixed(1).replace('.', ',')} detik`,
    'lt.stop.stalled': ({ s }) => `Berhenti sendiri: tidak ada jawaban selama ${s} detik`,
    'lt.stop.gave_up': ({ tries }) => `Berhenti sendiri: tidak ada pengguna yang lolos request "sekali per pengguna" (login) dalam ${tries} kali coba`,
    'lt.gaveUp': ({ n, total, tries, list }) => `${n} dari ${total} pengguna berhenti setelah ${tries} kali coba: request "sekali per pengguna" (misalnya login) terus gagal, jadi bebannya lebih rendah dari yang diminta. Cek akun uji pengguna ${list}.`,
    'lt.stop.internal': 'Tes gagal di server QA',
    'lt.meta': ({ origin, users, duration, time }) => `${origin} · ${users} pengguna · ${duration} · ${time}`,
    'lt.new': 'Load test baru',
    'lt.hint.blocked': 'Banyak jawaban 403 / 429: kemungkinan firewall atau CDN (Cloudflare, Akamai) yang memblokir beban, bukan situsnya. Minta agar IP server QA atau user agent "WEBARQ-QA-LoadTest" diizinkan, atau uji server origin langsung.',
    'lt.hint.unavailable': 'Banyak jawaban 503: server (atau load balancer-nya) menolak pekerjaan karena kelebihan beban.',
    'lt.verdict.pass': 'LULUS',
    'lt.verdict.fail': 'TIDAK LULUS',
    'lt.why.title.pass': 'Semua request dijawab dengan cukup cepat',
    'lt.why.title.passSome': 'Cukup cepat, dan hampir tidak ada request yang gagal',
    'lt.why.title.slowOnly': 'Semua request dijawab, tetapi terlalu lambat',
    'lt.why.title.slow': 'Situs menjawab terlalu lambat',
    'lt.why.title.errors': 'Terlalu banyak request yang gagal',
    'lt.why.title.both': 'Terlalu lambat, dan terlalu banyak request yang gagal',
    'lt.why.title.none': 'Tidak ada request yang dijawab',
    'lt.why.title.stopped': 'Tes berhenti sendiri sebelum selesai, untuk melindungi situs',
    'lt.why.title.internal': 'Tes terputus karena masalah di server QA, bukan di situs ini',
    'lt.why.title.other': 'Ada kriteria lulus yang tidak terpenuhi',
    'lt.why.facts': 'Apa yang terjadi',
    'lt.why.advice': 'Yang bisa dilakukan',
    'lt.why.allAnswered': ({ n }) => `Tesnya sendiri berjalan normal: semua ${n} request dijawab tanpa error. Tidak lulus hanya karena jawabannya terlalu lama.`,
    'lt.why.over': ({ list, more }) => `Yang melewati batas: ${list}${more ? ` dan ${more} lainnya` : ''}.`,
    'lt.why.always': ({ name, min }) => `Jawaban tercepat untuk ${name} pun butuh ${min}: lambat di setiap request, bukan hanya sesekali.`,
    'lt.why.topError': ({ what, where, n, errors }) => `Error terbanyak: ${what} di ${where}, ${n} dari ${errors} error. Semuanya ada di tabel Error di bawah.`,
    'lt.why.slow': 'Minta developer memeriksa cache halaman, query database, dan beban server. Waktunya dihitung sampai HTML atau jawaban API selesai diterima, tanpa gambar dan script; jaringan antara server QA dan situs ikut terhitung.',
    'lt.why.server': 'Server gagal saat membuat halaman. Minta developer melihat log aplikasi pada jam tes ini.',
    'lt.why.notFound': 'Halamannya tidak ditemukan. Periksa URL request tersebut.',
    'lt.why.login': 'Server meminta login, atau sesinya sudah habis. Periksa akun uji, menu Login, dan urutan request.',
    'lt.why.blocked': 'Server atau firewall-nya menolak request. Minta agar server QA diizinkan, lalu ulangi tes.',
    'lt.why.refused': 'Server tidak menerima request-nya. Periksa metode, parameter, header, dan body.',
    'lt.why.check': 'Ada jawaban, tetapi tidak sesuai dengan yang diminta di Cek respons atau Ambil nilai. Klik request yang gagal di Contoh request untuk melihat jawabannya.',
    'lt.why.timeout': 'Server tidak menjawab tepat waktu. Coba lagi dengan pengguna lebih sedikit untuk tahu berapa yang sanggup dilayani.',
    'lt.why.network': 'Koneksi gagal sebelum ada jawaban. Pastikan situsnya menyala dan bisa dibuka dari server QA.',
    'lt.why.few': ({ n }) => `Tes ini hanya ${n} request, jadi satu jawaban lambat sudah menentukan hasilnya. Ulangi dengan putaran lebih banyak, misalnya 10, supaya lebih pasti.`,
    'lt.verdict.sofar': 'sementara',
    'lt.verdict.partial': 'dihentikan sebelum selesai',
    'lt.check.p95': ({ value, limit, times }) => `Waktu respons: 95 % request dijawab dalam ${value}, batas ${limit}${times ? ` (${times}× batas)` : ''}`,
    'lt.check.errors': ({ value, limit }) => `Request gagal: ${value}, batas ${limit}`,
    'lt.check.apdex': ({ value, limit }) => `APDEX ${value} (≥ ${limit})`,
    'lt.check.noP95': 'Waktu respons: tidak ada jawaban yang bisa diukur',
    'lt.check.stopped': 'Tes berjalan sampai selesai: tidak, berhenti sendiri',
    'lt.stat.requests': 'request',
    'lt.stat.rps': 'request / detik (rata-rata)',
    'lt.stat.p50': 'waktu respons tengah (p50)',
    'lt.stat.p95': '95 % dijawab dalam (p95)',
    'lt.stat.p99': '99 % dijawab dalam (p99)',
    'lt.stat.errors': 'error',
    'lt.stat.apdex': ({ t: ms }) => `APDEX (T = ${ms})`,
    'lt.chart.rps': 'Request per detik',
    'lt.chart.p95': 'Waktu respons p95',
    'lt.chart.ok': 'Dijawab',
    'lt.chart.err': 'Error',
    'lt.chart.empty': 'Detik pertama sedang diukur…',
    'lt.tip': ({ t: s, users, requests, errors, p50, p95 }) => `Detik ${s} · ${users} pengguna\n${requests} request · ${errors} error\np50 ${p50} · p95 ${p95}`,
    'lt.aggregate': 'Per request (Aggregate Report)',
    'lt.col.url': 'Request',
    'lt.col.requests': 'Jumlah',
    'lt.col.errors': 'Error',
    'lt.col.mean': 'Rata-rata',
    'lt.col.min': 'Min',
    'lt.col.max': 'Maks',
    'lt.col.rps': '/ dtk',
    'lt.col.kbps': 'KB / dtk',
    'lt.col.codes': 'Jawaban',
    'lt.total': 'Total',
    'lt.once': 'sekali',
    'lt.iteration': 'Satu putaran (semua request)',
    'lt.iterationTitle': 'Semua request satu pengguna dari awal sampai akhir, tanpa jeda (JMeter: Transaction Controller). Error adalah putaran dengan request yang gagal.',
    'lt.errors': 'Error',
    'lt.errCol.type': 'Jenis error',
    'lt.errCol.step': 'Request',
    'lt.errCol.count': 'Jumlah',
    'lt.errCol.ofErrors': '% dari error',
    'lt.errCol.ofAll': '% dari request',
    'lt.samples': 'Contoh request',
    'lt.samplesLead': 'Jawaban pertama yang berhasil untuk tiap request dan beberapa yang gagal, lengkap dengan request, respons, dan nilai yang diambil (JMeter: View Results Tree). Klik salah satunya.',
    'lt.sampleCol.when': 'Detik',
    'lt.sampleCol.user': 'Pengguna',
    'lt.history': 'Load test sebelumnya',
    'lt.noHistory': 'Belum ada load test di server.',
    'lt.histItem': ({ users, s, p95, err }) => `${users} pengguna · ${s} · p95 ${p95} · ${err} error`,
    'lt.histVerdict.pass': 'lulus',
    'lt.histVerdict.fail': 'tidak lulus',
    'lt.histWhy.slow': 'terlalu lambat',
    'lt.histWhy.errors': 'ada error',
    'lt.histWhy.stopped': 'berhenti sendiri',
    'lt.chart.limit': ({ limit }) => `batas ${limit}`,
    'lt.gone': 'Load test ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'lt.done.toast': 'Load test selesai.',
    'lt.stepPrefix': ({ n }) => `Request ${n}:`,
    'lt.err.timeout': 'timeout',
    'lt.err.reset': 'koneksi diputus',
    'lt.err.refused': 'koneksi ditolak',
    'lt.err.dns': 'host tidak ditemukan',
    'lt.err.unreachable': 'host tidak terjangkau',
    'lt.err.tls': 'error TLS / sertifikat',
    'lt.err.bad_response': 'respons rusak',
    'lt.err.network': 'error jaringan',
    'lt.err.bad_url': 'bukan URL yang valid setelah variabel diisi',
    'lt.err.other_host': 'URL keluar dari situs setelah variabel diisi',
    'lt.err.unsafe_url': 'link logout, hapus, atau keranjang: tidak dikirim',
    'lt.err.bad_request': 'request tidak bisa dikirim',
    'err.load_no_consent': 'Centang dulu bahwa Anda berwenang memberi beban pada server ini.',
    'err.load_bad_method': ({ method }) => `${method} tidak didukung di sini.`,
    'err.load_bad_url': ({ url }) => `Bukan URL yang valid: ${url}`,
    'err.load_unsafe_url': ({ url }) => `${url} terlihat seperti link logout, hapus, atau keranjang: tidak dikirim.`,
    'err.load_body_too_big': ({ kb }) => `Body request paling besar ${kb} KB.`,
    'err.load_no_requests': 'Isi paling sedikit satu URL.',
    'err.load_too_many_requests': ({ max }) => `Paling banyak ${max} URL dalam satu load test.`,
    'err.load_too_many_writes': ({ max }) => `Paling banyak ${max} request POST, PUT, PATCH, atau DELETE dalam satu load test.`,
    'err.load_mixed_hosts': ({ origin }) => `Semua URL harus di ${origin}: satu load test membebani satu situs.`,
    'err.load_too_many_users': ({ max }) => `Antara 1 dan ${max} pengguna.`,
    'err.load_bad_duration': ({ max }) => `Antara 10 dan ${max} detik.`,
    'err.load_busy': 'Sudah ada load test yang berjalan (mungkin dari tester lain). Tunggu sampai selesai.',
    'err.load_perf_running': 'Pengukuran Lighthouse sedang berjalan: keduanya akan saling mengganggu. Tunggu sampai selesai.',
    'err.load_gone': 'Load test ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'err.load_no_steps': 'Tambahkan paling sedikit satu request.',
    'err.load_too_many_steps': ({ max }) => `Paling banyak ${max} request berurutan; untuk halaman lebih banyak pakai Banyak URL.`,
    'err.load_no_origin': 'Tulis URL lengkap di request pertama, misalnya https://staging.example.com/.',
    'err.load_step_no_url': 'isi URL atau path, misalnya /login.',
    'err.load_bad_var_name': ({ name }) => `“${name}” tidak bisa menjadi nama variabel: hanya huruf, angka, dan _, diawali huruf.`,
    'err.load_bad_extract': ({ name }) => `${name}: isi apa yang diambil dan dari mana.`,
    'err.load_bad_json_path': ({ path }) => `${path} bukan JSON path seperti $.data.token (atau cek seperti $.status = ok).`,
    'err.load_bad_regex': ({ pattern }) => `${pattern} bukan regular expression yang valid.`,
    'err.load_too_many_extract': ({ max }) => `paling banyak ${max} nilai yang diambil.`,
    'err.load_too_many_asserts': ({ max }) => `paling banyak ${max} cek.`,
    'err.load_bad_assert': ({ value }) => `“${value}” bukan cek yang valid.`,
    'err.load_bad_status': ({ value }) => `“${value}” bukan daftar kode status seperti 200, 302, atau 2xx.`,
    'err.load_unknown_function': ({ name }) => `\${${name}} bukan fungsi yang dikenal alat ini.`,
    'err.load_unknown_var': ({ name }) => `\${${name}} belum didefinisikan: tambahkan kolom CSV atau ambil nilai dengan nama itu di salah satu request.`,
    'err.load_csv_too_big': ({ kb }) => `Data uji paling besar ${kb} KB.`,
    'err.load_csv_empty': 'File CSV perlu baris judul dan paling sedikit satu baris data.',
    'err.load_csv_too_many_columns': ({ max }) => `File CSV paling banyak ${max} kolom.`,
    'err.load_csv_bad_column': ({ name }) => `Kolom CSV “${name}” tidak bisa menjadi nama variabel (atau muncul dua kali): hanya huruf, angka, dan _, diawali huruf.`,
    'err.load_csv_too_many_rows': ({ max }) => `File CSV paling banyak ${max} baris.`,
    'err.load_try_busy': 'Ada percobaan lain yang sedang berjalan: coba lagi beberapa detik lagi.',
    'err.load_sample_gone': 'Request ini tidak disimpan.',
  },
});

const SESSION_KEY = 'wqa:load';
const FORM_KEY = 'wqa:load:form';

let ctx = { root: null, active: () => false, badge: () => {}, header: () => null, segmented: null };
let current = null;
let history = [];
let historyInfo = null; // how long the server keeps results
let limits = null;
let pollTimer = null;
let view = null;
const JMX_MB = 5;
let imported = null; // the last .jmx file: { name, count, notes, before, data }, to show and to undo
let dataOpen = false; // the test data section stays closed until needed
let consent = false; // never remembered: asked again for every test
const form = loadForm();

function loadForm() {
  const base = { v: 2, kind: 'requests', urls: '', sitemap: '', users: 5, rampSec: 1, loops: 1, infinite: false, durationSec: 60, pauseSec: 0, passSec: 1, passErrorPct: 1 };
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}') || {};
  } catch {
    /* a broken entry: start again */
  }
  if (saved.v !== 2) saved = fromOldForm(saved);
  return {
    ...base,
    ...saved,
    kind: saved.kind === 'list' ? 'list' : 'requests',
    scenario: scenarioState(saved.scenario),
  };
}

/** A form saved before it followed JMeter: what was typed moves to the new fields. */
function fromOldForm({ kind, mode, url = '', urls = '', sitemap = '', apis, scenario }) {
  // Steps nothing was typed in (the old form opened with "/") are left out, the others start closed.
  const typed = (x) => x?.url?.trim() && (scenario.origin || x.url.trim() !== '/');
  const kept = (Array.isArray(scenario?.steps) ? scenario.steps : []).filter(typed).map((x) => ({ ...x, open: false }));
  const old = kept.length ? { ...scenario, steps: kept } : undefined;
  if (kind === 'scenario') return { kind: 'requests', urls, sitemap, scenario: old };
  const posts = (Array.isArray(apis) ? apis : []).filter((a) => a.url?.trim()).map((a) => newStep({ method: 'POST', url: a.url, body: a.body || '', headers: a.headers || '' }));
  const steps = [...(mode !== 'list' && url.trim() ? [newStep({ url })] : []), ...posts];
  return { kind: mode === 'list' && urls.trim() && !posts.length ? 'list' : 'requests', urls, sitemap, scenario: steps.length ? { steps } : old };
}
const saveForm = () => localStorage.setItem(FORM_KEY, JSON.stringify(form));

const errText = (body, fallback) => {
  if (!body?.code) return body?.error || fallback;
  const s = t(`err.${body.code}`, body.params || {});
  const text = s === `err.${body.code}` ? body.error : s;
  return body.params?.step ? `${t('lt.stepPrefix', { n: body.params.step })} ${text}` : text;
};

async function api(path, opts = {}) {
  const res = await serverFetch(`/api${path}`, {
    ...opts,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(errText(body, res.statusText)), { status: res.status, body });
  return body;
}

const lang = () => document.documentElement.lang || undefined;
const timeLabel = (ms) => new Date(ms).toLocaleString(lang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const parseUrls = (text) =>
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
const ms = (v) => (typeof v !== 'number' ? '–' : v >= 1000 ? `${(v / 1000).toLocaleString(lang(), { maximumFractionDigits: 2 })} s` : `${Math.round(v)} ms`);
const int = (v) => (typeof v === 'number' ? Math.round(v).toLocaleString(lang()) : '–');
const dec = (v, d = 1) => (typeof v === 'number' ? v.toLocaleString(lang(), { maximumFractionDigits: d }) : '–');
const pct = (v) => `${(100 * v).toLocaleString(lang(), { maximumFractionDigits: v < 0.01 && v > 0 ? 2 : 1 })} %`;
const apdexText = (v) => (typeof v === 'number' ? v.toLocaleString(lang(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–');
const durationText = (s) => (s % 60 === 0 ? t('lt.min', { n: s / 60 }) : t('lt.sec', { n: s }));
/** How long a test is: its loops, or its time. */
const lengthText = ({ loops, durationSec }) => (loops ? t('lt.nLoops', { n: loops }) : durationText(durationSec));
const pathOf = (url) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
};
const numOrNull = (v) => (String(v ?? '').trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/* ---------------- Life cycle (called by perf.js) ---------------- */

export function initLoad(c) {
  ctx = { ...ctx, ...c };
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) load(id, { quiet: true });
  else refreshHistory();
}

export function renderLoad() {
  view = null;
  draw();
  refreshHistory();
}

async function load(id, { quiet = false } = {}) {
  try {
    current = await api(`/loadtest/${id}`);
    sessionStorage.setItem(SESSION_KEY, id);
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(SESSION_KEY);
      if (current?.id === id) current = null;
      if (!quiet) toast(t('lt.gone'));
    } else if (!quiet) toast(err.message);
  }
  updateBadge();
  if (ctx.active()) draw();
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (current?.status !== 'running') return;
  pollTimer = setTimeout(() => {
    const id = current?.id;
    if (!id) return;
    api(`/loadtest/${id}`)
      .then((next) => {
        const finished = current?.id === id && current.status === 'running' && next.status !== 'running';
        current = next;
        if (finished) {
          refreshHistory();
          if (!ctx.active()) toast(t('lt.done.toast'), 'info');
        }
      })
      .catch((err) => {
        if (err.status === 404) {
          sessionStorage.removeItem(SESSION_KEY);
          current = null;
        }
      })
      .finally(() => {
        updateBadge();
        if (ctx.active()) draw();
        schedulePoll();
      });
  }, ctx.active() ? 1000 : 5000);
}

function updateBadge() {
  ctx.badge(current?.status === 'running' ? `${current.elapsedSec}s` : null);
}

function refreshHistory() {
  api('/loadtests')
    .then((res) => {
      history = res.tests;
      historyInfo = res.history || null;
      limits = res.limits;
      if (ctx.active() && !current) draw();
      else if (view?.history) fillHistory(view.history);
    })
    .catch(() => {});
}

/* ---------------- Drawing ---------------- */

function draw() {
  if (!ctx.root || !ctx.active()) return;
  if (current) drawResults();
  else drawSetup();
}

function drawSetup() {
  view = null;
  // Keep the page where it is when the form is drawn again (adding a request, a value, a check).
  const scrollers = [document.scrollingElement, ctx.root].filter(Boolean);
  const redraw = () => {
    saveForm();
    const at = scrollers.map((s) => s.scrollTop);
    drawSetup();
    scrollers.forEach((s, i) => (s.scrollTop = at[i]));
  };
  const max = { users: limits?.users || 200, rampSec: limits?.rampSec || 120, loops: limits?.loops || 1000, durationSec: limits?.durationSec || 300, passSec: (limits?.stopP95Ms || 10_000) / 1000, passErrorPct: 100 * (limits?.stopErrorRate || 0.5) };
  const list = form.kind === 'list';

  /* Users: JMeter's Thread Group */
  const numbers = {};
  const number = (key, hi, lo = 0, step = 1) => {
    const input = (numbers[key] = el('input', { type: 'number', className: 'lt-num', value: form[key], min: lo, max: hi, step, inputMode: step < 1 ? 'decimal' : 'numeric' }));
    input.addEventListener('input', () => ((form[key] = input.value), saveForm(), update()));
    return el('label', { className: 'lt-field', title: t(`lt.${key}Title`) }, [el('span', { textContent: t(`lt.${key}`) }), input]);
  };
  const infinite = el('input', { type: 'checkbox', checked: form.infinite });
  infinite.addEventListener('change', () => ((form.infinite = infinite.checked), redraw()));
  const planLine = el('p', { className: 'lt-plan' });
  const group = el('section', { className: 'sc-card sc-form' }, [
    el('div', { className: 'lt-head' }, [el('h3', { textContent: t('lt.group') }), el('small', { textContent: 'Thread Group' })]),
    el('div', { className: 'lt-group' }, [number('users', max.users, 1), number('rampSec', max.rampSec), form.infinite ? number('durationSec', max.durationSec, 10) : number('loops', max.loops, 1), number('pauseSec', 10, 0, 0.5)]),
    el('label', { className: 'toggle lt-infinite' }, [infinite, el('span', { textContent: t('lt.infinite') })]),
    planLine,
  ]);

  /* What to send: HTTP requests in order, or many URLs (pasted, or read from a sitemap) */
  const kinds = ctx.segmented(
    ['requests', 'list'].map((k) => [k, t(`lt.kind.${k}`)]),
    form.kind,
    (k) => ((form.kind = k), redraw()),
  );
  const listFields = () => {
    const area = el('textarea', { value: form.urls, placeholder: t('sc.listPh'), ariaLabel: t('lt.kind.list'), spellcheck: false, rows: 6 });
    area.addEventListener('input', () => ((form.urls = area.value), saveForm(), update()));
    const sm = el('input', { type: 'text', className: 'sc-input', value: form.sitemap, placeholder: t('sc.sitemapPh'), ariaLabel: t('sc.sitemapPh'), spellcheck: false });
    const read = el('button', { type: 'button', className: 'btn', textContent: t('sc.readSitemap') });
    sm.addEventListener('input', () => ((form.sitemap = sm.value), saveForm()));
    sm.addEventListener('keydown', (e) => e.key === 'Enter' && read.click());
    read.addEventListener('click', async () => {
      if (!sm.value.trim()) return sm.focus();
      read.disabled = true;
      read.textContent = t('sc.reading');
      try {
        const res = await api('/sitemap', { method: 'POST', body: { url: sm.value.trim(), auth: loadAuth() } });
        if (!res.urls.length) return toast(t('sc.sitemapEmpty'));
        form.urls = res.urls.slice(0, limits?.requests || 100).join('\n');
        toast(t('sc.sitemapLoaded', { n: res.urls.length }), 'info');
        redraw();
      } catch (err) {
        toast(err.message);
      } finally {
        read.disabled = false;
        read.textContent = t('sc.readSitemap');
      }
    });
    return [el('p', { className: 'sc-note', textContent: t('lt.listLead') }), area, el('div', { className: 'sc-row' }, [sm, read])];
  };
  const dataPanel = () => {
    const [note, fields] = dataEditor({ sc: form.scenario, save: saveForm, redraw });
    return panel(t('ls.dataTitle'), note, dataOpen, (isOpen) => (dataOpen = isOpen), fields);
  };
  const writesWarn = el('p', { className: 'sc-note over', textContent: t('lt.writesWarn') });
  const what = el('section', { className: 'sc-card sc-form' }, [
    el('div', { className: 'lt-head' }, [el('h3', { textContent: t('lt.what') }), kinds]),
    ...(list ? listFields() : requestEditor({ sc: form.scenario, save: saveForm, redraw, changed: () => update() })),
    list ? null : dataPanel(),
    writesWarn,
  ]);

  /* When the test passes */
  const passLine = el('p', { className: 'lt-plan' });
  const pass = el('section', { className: 'sc-card sc-form' }, [
    el('div', { className: 'lt-head' }, [el('h3', { textContent: t('lt.pass') })]),
    el('div', { className: 'lt-group' }, [number('passSec', max.passSec, 0.1, 0.1), number('passErrorPct', max.passErrorPct, 0, 0.5)]),
    passLine,
  ]);

  /* Permission, trial run, start */
  const box = el('input', { type: 'checkbox', checked: consent });
  box.addEventListener('change', () => ((consent = box.checked), update()));
  const consentRow = el('label', { className: 'toggle lt-consent' }, [box, el('span', { textContent: t('lt.consent') })]);
  const limitsNote = limits ? el('p', { className: 'sc-note', textContent: t('lt.limits', { users: limits.users, min: limits.durationSec / 60, rate: Math.round(limits.stopErrorRate * 100), p95: limits.stopP95Ms / 1000 }) }) : null;
  const missing = el('p', { className: 'sc-note lt-missing', role: 'status' });
  const loginsNote = el('p', { className: 'sc-note', textContent: t('sc.loginsNote') });
  const extras = () => {
    const { auth, storageState } = startExtras();
    return { auth, storageState, locale: getLang() };
  };
  const load = () => (list ? { requests: parseUrls(form.urls).map((url) => ({ method: 'GET', url: fullUrl(url) })) } : scenarioBody(form.scenario));
  const attempt = list ? null : trial({ body: () => ({ ...load(), ...extras() }), api });
  const start = el('button', { type: 'button', className: 'btn primary lt-start', textContent: t('lt.start') });
  start.addEventListener('click', async () => {
    // The button is never greyed out: with something missing, it leads there.
    const need = missingPart();
    if (need) {
      missing.classList.add('over');
      need.input?.scrollIntoView({ block: 'center' });
      return need.input?.focus({ preventScroll: true, focusVisible: true });
    }
    start.disabled = true;
    start.textContent = t('lt.starting');
    try {
      current = await api('/loadtest', {
        method: 'POST',
        body: {
          ...load(),
          users: Number(form.users),
          rampSec: Number(form.rampSec),
          ...(form.infinite ? { durationSec: Number(form.durationSec) } : { loops: Number(form.loops) }),
          thinkMs: Number(form.pauseSec) * 1000,
          criteria: { p95Ms: Math.round(Number(form.passSec) * 1000), errorPct: Number(form.passErrorPct) },
          consent,
          ...extras(),
        },
      });
      consent = false;
      sessionStorage.setItem(SESSION_KEY, current.id);
      updateBadge();
      draw();
      ctx.root.scrollTop = 0;
      schedulePoll();
    } catch (err) {
      toast(err.message);
      start.disabled = false;
      start.textContent = t('lt.start');
    }
  });

  /** The first of these numbers that is missing or out of range: { text, input }. */
  const decimal = new Set(['pauseSec', 'passSec', 'passErrorPct']);
  function firstBad(checks) {
    for (const [key, lo, hi] of checks) {
      const v = numOrNull(form[key]);
      if (v === null || v < lo || v > hi || (!decimal.has(key) && !Number.isInteger(v))) return { text: t('lt.badNumber', { name: t(`lt.${key}`), lo: lo.toLocaleString(lang()), hi }), input: numbers[key] };
    }
    return null;
  }
  const badNumber = () =>
    firstBad([['users', 1, max.users], ['rampSec', 0, max.rampSec], form.infinite ? ['durationSec', 10, max.durationSec] : ['loops', 1, max.loops], ['pauseSec', 0, 10]]);
  const badCriterion = () => firstBad([['passSec', 0.1, max.passSec], ['passErrorPct', 0, max.passErrorPct]]);

  const counted = () => (list ? { steps: parseUrls(form.urls).length, writes: 0, once: 0 } : scenarioCount(form.scenario));

  /** What still keeps the test from starting, from the top of the form down: { text, input } or null. */
  function missingPart() {
    const bad = badNumber();
    if (bad) return bad;
    if (!counted().steps) return { text: t('lt.needUrl'), input: what.querySelector(list ? 'textarea' : '.lt-step-url') };
    return badCriterion() || (consent ? null : { text: t('lt.needConsent'), input: box });
  }

  /** The plan in a sentence, and what is still missing before the test can start. */
  function update() {
    const count = counted();
    const bad = badNumber();
    const n = Object.fromEntries(['users', 'rampSec', 'loops', 'durationSec', 'pauseSec'].map((k) => [k, Number(form[k])]));
    planLine.className = `lt-plan${bad ? ' over' : ''}`;
    // The server lets the last user in halfway through the test at the latest.
    planLine.textContent = bad?.text || (form.infinite ? t('lt.planTime', { ...n, rampSec: Math.min(n.rampSec, Math.floor(n.durationSec / 2)) }) : t('lt.planLoops', { ...n, total: n.users * (n.loops * (count.steps - count.once) + count.once) }));
    writesWarn.hidden = !count.writes;
    const badPass = badCriterion();
    passLine.className = `lt-plan${badPass ? ' over' : ''}`;
    passLine.textContent = badPass?.text || t('lt.passIf', { p95: ms(Number(form.passSec) * 1000), errors: dec(Number(form.passErrorPct), 2) });
    missing.textContent = missingPart()?.text || '';
    missing.classList.remove('over');
    loginsNote.hidden = !usesLogins(list ? parseUrls(form.urls) : form.scenario.steps.map((s) => s.url));
    if (attempt) attempt.button.disabled = !count.steps;
  }

  const historyBox = el('div', { className: 'sc-history' });
  fillHistory(historyBox);
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      ctx.header(t('lt.lead')),
      importBar(redraw),
      group,
      what,
      pass,
      el('section', { className: 'sc-card sc-form lt-launch' }, [
        consentRow,
        el('div', { className: 'sc-foot' }, [el('div', { className: 'pf-foot-notes' }, [limitsNote, loginsNote]), attempt?.button, start]),
        missing,
        attempt?.box,
      ]),
      el('section', { className: 'sc-card' }, [el('h3', { textContent: t('lt.history') }), historyBox]),
    ]),
  );
  update();
}

/* ---------- Import from JMeter ---------- */

/** The bar above the form: choose or drop a .jmx file; after that what was read, and what was not. */
function importBar(redraw) {
  const file = el('input', { type: 'file', multiple: true, accept: '.jmx,.csv,.txt', hidden: true });
  file.addEventListener('change', async () => {
    const files = [...file.files];
    file.value = '';
    if (files.length && (await importJmx(files))) redraw();
  });
  const pick = el('button', { type: 'button', className: 'btn small', textContent: t('lt.jmx.pick'), onclick: () => file.click() });
  const bar = el('section', { className: 'lt-import' }, [el('p', {}, t('lt.jmx.lead')), pick, file]);
  const isFile = (e) => e.dataTransfer?.types.includes('Files');
  bar.addEventListener('dragover', (e) => {
    if (!isFile(e)) return;
    e.preventDefault();
    bar.classList.add('over');
  });
  bar.addEventListener('dragleave', (e) => !bar.contains(e.relatedTarget) && bar.classList.remove('over'));
  bar.addEventListener('drop', async (e) => {
    if (!isFile(e)) return;
    e.preventDefault();
    bar.classList.remove('over');
    if (await importJmx([...e.dataTransfer.files])) redraw();
  });
  if (!imported) return bar;

  const { name, count, notes, before, data } = imported;
  const undo = () => {
    Object.assign(form, before);
    setTestData(data);
    imported = null;
    toast(t('lt.jmx.undone'), 'info');
    redraw();
  };
  bar.append(
    el('div', { className: 'lt-import-done', role: 'status' }, [
      el('div', { className: 'sc-row' }, [
        el('strong', { textContent: t('lt.jmx.done', { name, n: count }) }),
        el('button', { type: 'button', className: 'btn small ghost', textContent: t('lt.jmx.undo'), onclick: undo }),
        el('button', { type: 'button', className: 'btn small ghost', textContent: t('lt.jmx.close'), onclick: () => ((imported = null), redraw()) }),
      ]),
      notes.length ? el('h4', { textContent: t('lt.jmx.notes') }) : el('p', { className: 'sc-note', textContent: t('lt.jmx.clean') }),
      notes.length ? el('ul', {}, notes.map((n) => el('li', { textContent: jmxNote(n) }))) : null,
    ]),
  );
  return bar;
}

function jmxNote({ id, ...n }) {
  if (id === 'clamped') return t('lt.jmx.clamped', { what: t(`lt.${n.key}`), from: n.from.toLocaleString(lang()), to: n.to.toLocaleString(lang()) });
  if (id === 'groups') return t('lt.jmx.groups', { used: n.used, others: n.others.join(', ') });
  const names = n.names && n.names.slice(0, 8).join(', ') + (n.names.length > 8 ? ', …' : '');
  return t(`lt.jmx.${id}`, { ...n, names });
}

/** Fills the form from the .jmx file among `files` (and its CSV file); true when it did. */
async function importJmx(files) {
  const plan = files.find((f) => /\.jmx$/i.test(f.name)) || files.find((f) => !/\.(csv|txt)$/i.test(f.name));
  if (!plan) return toast(t('lt.jmx.err.noFile')), false;
  if (plan.size > JMX_MB * 1024 ** 2) return toast(t('lt.jmx.err.tooBig', { mb: JMX_MB })), false;
  const read = readJmx(await plan.text());
  if (read.error) return toast(t(`lt.jmx.err.${read.error}`)), false;

  const before = structuredClone(form);
  const data = testData();
  const { scenario, ...numbers } = read.form;
  const notes = [...read.notes];
  setTestData(null);
  if (read.csv) {
    const same = files.find((f) => f.name.toLowerCase() === read.csv.file.toLowerCase());
    const table = same || files.find((f) => f !== plan && /\.(csv|txt)$/i.test(f.name));
    if (![',', ';', '\t'].includes(read.csv.delimiter)) notes.unshift({ id: 'csvMark', mark: read.csv.delimiter });
    else if (!table) notes.unshift({ id: 'csvNeeded', file: read.csv.file || 'CSV', columns: read.csv.names.join(read.csv.delimiter) });
    else if (setTestData({ name: table.name, text: csvWithHeader(await table.text(), read.csv) })) {
      scenario.dataName = table.name;
      if (!same) notes.unshift({ id: 'csvOther', file: read.csv.file || 'CSV', name: table.name });
    }
    dataOpen = !testData();
  }
  Object.assign(form, numbers, { kind: 'requests', scenario: scenarioState(scenario) });
  imported = { name: plan.name, count: scenario.steps.length, notes, before, data };
  return true;
}

/** Why a saved test did not pass, in a word or two. */
function histWhy(h) {
  if (h.status === 'stopped') return t('lt.histWhy.stopped');
  // Tests saved before the criteria were kept with the list: the usual ones applied.
  const failed = h.failed || [limits && h.p95 > limits.passP95Ms && 'p95', limits && h.errorRate * 100 > limits.passErrorPct && 'errors'];
  return [failed.includes('p95') && h.p95 !== null ? t('lt.histWhy.slow') : '', failed.includes('errors') ? t('lt.histWhy.errors') : ''].filter(Boolean).join(', ');
}

function fillHistory(box) {
  historyList(box, {
    items: history,
    activeId: current?.id,
    info: historyInfo,
    empty: t('lt.noHistory'),
    render: (h) => [
      el('strong', { textContent: h.origin }),
      el('small', { textContent: timeLabel(h.createdAt) }),
      el('small', { textContent: t('lt.histItem', { users: h.users, s: lengthText(h), p95: ms(h.p95), err: pct(h.errorRate) }) }),
      h.verdict && h.status !== 'running'
        ? el('small', { className: `bchk-chip ${h.verdict}`, textContent: [t(`lt.histVerdict.${h.verdict}`), h.verdict === 'fail' ? histWhy(h) : ''].filter(Boolean).join(': ') })
        : el('small', { textContent: h.status === 'running' ? '…' : h.status === 'done' ? '' : h.status === 'cancelled' ? t('lt.cancelled') : '!' }),
    ],
    onOpen: (h) => ((view = null), load(h.id)),
    describe: (h) => `${hostOf(h.origin, h.origin)} · ${timeLabel(h.createdAt)}`,
    onDelete: async (h) => {
      await api(`/loadtest/${h.id}?purge=1`, { method: 'DELETE' });
      if (current?.id === h.id) {
        current = null;
        sessionStorage.removeItem(SESSION_KEY);
        updateBadge();
        view = null;
        draw();
      }
      refreshHistory();
    },
  });
}

/* ---------- Results ---------- */

function statusText(s) {
  if (s.status === 'running' && s.loops) return t('lt.runningLoops', { done: s.loops.done, total: s.loops.total, s: s.elapsedSec, users: s.active });
  if (s.status === 'running') return t('lt.running', { s: Math.min(s.elapsedSec, s.config.durationSec), total: s.config.durationSec, users: s.active });
  if (s.status === 'done') return t('lt.done');
  if (s.status === 'cancelled') return t('lt.cancelled');
  return t(`lt.stop.${s.stop?.code || 'internal'}`, s.stop?.params || {});
}

function buildResults(s) {
  const bar = el('span', { className: 'batch-bar-fill' });
  const status = el('strong');
  const meta = el('span', { className: 'sc-meta' });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/loadtest/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el('button', {
    type: 'button',
    className: 'btn small primary',
    textContent: t('lt.new'),
    onclick: () => {
      current = null;
      sessionStorage.removeItem(SESSION_KEY);
      updateBadge();
      draw();
      refreshHistory();
    },
  });
  const exportLink = (name) => el('a', { className: 'btn small ghost sc-export', href: `/api/loadtest/${s.id}/${name}.csv`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name: `${name}.csv` }), download: '' });
  const hints = el('div', { className: 'lt-hints' });
  const verdict = el('div', { className: 'lt-verdict-box' });
  const cards = el('div', { className: 'sc-cards' });
  const charts = el('div', { className: 'lt-charts' });
  const table = el('div', { className: 'pf-table-wrap' });
  const errors = el('div', { className: 'pf-table-wrap' });
  const errorsCard = el('section', { className: 'sc-card', hidden: true }, [el('div', { className: 'sc-filter lt-chart-head' }, [el('h3', { textContent: t('lt.errors') }), exportLink('errors')]), errors]);
  const samples = el('div', { className: 'pf-table-wrap' });
  const samplesCard = el('section', { className: 'sc-card', hidden: true }, [el('h3', { textContent: t('lt.samples') }), el('p', { className: 'sc-note', textContent: t('lt.samplesLead') }), samples]);
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), bar, status, meta, cancel, again, hints, verdict, cards, charts, table, errors, errorsCard, samples, samplesCard, history: historyBox, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      ctx.header(t('lt.lead')),
      el('section', { className: 'sc-card sc-progress' }, [el('div', { className: 'sc-progress-top' }, [status, meta, el('div', { className: 'sc-actions' }, [cancel, again])]), el('div', { className: 'batch-bar' }, bar), verdict, hints]),
      cards,
      el('section', { className: 'sc-card' }, [el('div', { className: 'sc-filter lt-chart-head' }, [exportLink('timeline')]), charts]),
      el('section', { className: 'sc-card' }, [el('div', { className: 'sc-filter lt-chart-head' }, [el('h3', { textContent: t('lt.aggregate') }), exportLink('aggregate')]), table]),
      errorsCard,
      samplesCard,
      el('section', { className: 'sc-card' }, [el('h3', { textContent: t('lt.history') }), historyBox]),
    ]),
  );
  fillHistory(historyBox);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.bar)) buildResults(s);
  const v = view;
  const running = s.status === 'running';
  v.status.textContent = statusText(s);
  v.status.className = s.status === 'stopped' || s.status === 'error' ? 'lt-stopped' : '';
  v.meta.textContent = t('lt.meta', { origin: s.origin, users: s.config.users, duration: lengthText(s.config), time: timeLabel(s.createdAt) });
  const part = !s.loops ? s.elapsedSec / s.config.durationSec : running ? s.loops.done / s.loops.total : 1;
  v.bar.style.width = `${Math.min(100, 100 * part)}%`;
  v.cancel.hidden = !running;
  v.again.hidden = running;
  const quit = s.gaveUp?.users || [];
  const notes = s.hints.map((h) => t(`lt.hint.${h}`));
  if (s.loops?.timeUp) notes.unshift(t('lt.timeUp', { done: s.loops.done, total: s.loops.total, min: s.config.durationSec / 60 }));
  if (quit.length) notes.unshift(t('lt.gaveUp', { n: quit.length, total: s.config.users, tries: s.gaveUp.tries, list: quit.slice(0, 10).join(', ') + (quit.length > 10 ? ', …' : '') }));
  v.hints.replaceChildren(...notes.map((text) => el('p', { className: 'sc-note over', textContent: text })));
  v.verdict.replaceChildren(...[verdictView(s)].filter(Boolean));

  const tot = s.total;
  const errClass = !tot.requests ? '' : tot.errorRate > 0.05 ? 'fail' : tot.errorRate > 0 ? 'warn' : 'pass';
  const p95Check = tot.requests ? s.verdict?.checks.find((c) => c.id === 'p95') : null;
  const apdexClass = typeof tot.apdex !== 'number' || !tot.requests ? '' : tot.apdex >= 0.94 ? 'pass' : tot.apdex >= 0.7 ? 'warn' : 'fail';
  const stat = (value, key, cls = '', params = {}, title = '') => el('div', { className: `sc-stat ${cls}`, title }, [el('strong', { textContent: value }), el('small', { textContent: t(key, params) })]);
  v.cards.replaceChildren(
    stat(int(tot.requests), 'lt.stat.requests'),
    stat(tot.rps === null ? '–' : dec(tot.rps), 'lt.stat.rps'),
    stat(ms(tot.p50), 'lt.stat.p50'),
    stat(ms(tot.p95), 'lt.stat.p95', p95Check ? (p95Check.pass ? 'pass' : 'fail') : ''),
    stat(ms(tot.p99), 'lt.stat.p99'),
    stat(pct(tot.errorRate), 'lt.stat.errors', errClass),
    stat(tot.requests ? apdexText(tot.apdex) : '–', 'lt.stat.apdex', apdexClass, { t: ms(s.config.apdex?.t ?? 500) }, t('lt.stat.apdexTitle')),
  );

  const sig = `${s.timeline.length}|${s.status}|${getLang()}|${document.documentElement.dataset.theme}`;
  if (v.sig.charts !== sig) {
    v.sig.charts = sig;
    v.charts.replaceChildren(...charts(s));
  }
  v.table.replaceChildren(aggregateTable(s));
  v.errorsCard.hidden = !s.errors?.length;
  if (s.errors?.length) v.errors.replaceChildren(errorsTable(s));
  const sampleSig = `${s.samples?.length}|${getLang()}`;
  v.samplesCard.hidden = !s.samples?.length;
  if (s.samples?.length && v.sig.samples !== sampleSig) {
    v.sig.samples = sampleSig;
    v.samples.replaceChildren(samplesTable(s));
  }
}

/** Passed or not, in plain words: the criteria one by one, what happened and what to do about it. */
function verdictView(s) {
  const v = s.verdict;
  if (!v || (!s.total.requests && s.status === 'running')) return null;
  const why = explainVerdict(s);
  const value = { p95: ms, errors: (x) => (typeof x === 'number' ? `${dec(x, 2)} %` : '–'), apdex: apdexText };
  const note = !v.final ? t('lt.verdict.sofar') : !v.complete ? t('lt.verdict.partial') : '';
  const check = (c) => {
    const times = c.id === 'p95' && !c.pass && typeof c.value === 'number' && c.value >= 1.1 * c.limit ? dec(c.value / c.limit, 1) : '';
    return el('li', { className: c.pass ? 'pass' : 'fail' }, [
      el('span', { className: 'lt-mark', textContent: c.pass ? '✓' : '✕', ariaHidden: 'true' }),
      el('span', { textContent: c.id === 'stopped' ? t('lt.check.stopped') : c.id === 'p95' && typeof c.value !== 'number' ? t('lt.check.noP95') : t(`lt.check.${c.id}`, { value: value[c.id](c.value), limit: value[c.id](c.limit), times }) }),
    ]);
  };
  const words = {
    over: ({ list, more }) => ({ list: list.map((e) => `${e.name} (${ms(e.p95)})`).join(', '), more }),
    always: ({ name, min }) => ({ name, min: ms(min) }),
    topError: ({ step, key, n, errors }) => ({ what: failText(s.config, step, key), where: stepTitle(s.config, step), n: int(n), errors: int(errors) }),
  };
  const lines = (title, items) =>
    items.length ? el('div', { className: 'lt-why' }, [el('h4', { textContent: t(title) }), el('ul', {}, items.map((x) => el('li', { textContent: t(`lt.why.${x.id}`, words[x.id]?.(x) ?? x) })))]) : null;
  return el('div', { className: `lt-verdict ${v.pass ? 'pass' : 'fail'}${v.final ? '' : ' sofar'}` }, [
    el('p', { className: 'lt-verdict-head' }, [el('strong', { textContent: t(v.pass ? 'lt.verdict.pass' : 'lt.verdict.fail') }), el('b', { textContent: t(`lt.why.title.${why.title}`) }), note ? el('small', { textContent: note }) : null]),
    el('ul', { className: 'lt-checks' }, v.checks.map(check)),
    lines('lt.why.facts', why.facts),
    lines('lt.why.advice', why.advice),
  ]);
}

/* ---------- Charts: two, one axis each (requests per second; p95 in ms) ---------- */

const W = 640;
const H = 180;
const PAD = { l: 48, r: 14, t: 10, b: 24 };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A round top for the y axis: 1, 2, 2.5 or 5 × a power of ten. */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

function charts(s) {
  const tl = s.timeline;
  if (tl.length < 3 && s.status !== 'running') return [el('p', { className: 'sc-empty', textContent: t('lt.chart.short') })];
  if (!tl.length) return [el('p', { className: 'sc-empty', textContent: t('lt.chart.empty') })];
  return [
    lineChart(s, { title: t('lt.chart.rps'), series: [{ key: 'requests', label: t('lt.chart.ok'), cls: 'lt-s-main' }, { key: 'errors', label: t('lt.chart.err'), cls: 'lt-s-err' }], fmt: (v) => v.toLocaleString(lang(), { maximumFractionDigits: 1 }) }),
    lineChart(s, { title: t('lt.chart.p95'), series: [{ key: 'p95', label: 'p95', cls: 'lt-s-main' }], fmt: ms, limit: s.config.criteria?.p95Ms }),
  ];
}

function lineChart(s, { title, series, fmt, limit = null }) {
  const tl = s.timeline;
  const total = Math.max(s.loops ? 2 : s.config.durationSec, tl.length); // with loops: as long as it takes
  const max = niceMax(Math.max(limit ?? 0, ...series.flatMap((sr) => tl.map((p) => p[sr.key] ?? 0))));
  const x = (sec) => PAD.l + ((sec - 1) / Math.max(1, total - 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const grid = [0, 0.5, 1].map((f) => `<line class="lt-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(max * f)}" y2="${y(max * f)}"/><text class="lt-axis" x="${PAD.l - 6}" y="${y(max * f) + 4}" text-anchor="end">${esc(fmt(max * f))}</text>`).join('');
  const ticks = [...new Set([1, Math.round(total / 2), total])].map((sec) => `<text class="lt-axis" x="${x(sec)}" y="${H - 6}" text-anchor="middle">${esc(durationText(sec))}</text>`).join('');
  const lines = series
    .map((sr) => {
      const pts = tl.filter((p) => typeof p[sr.key] === 'number').map((p) => `${x(p.t).toFixed(1)},${y(p[sr.key]).toFixed(1)}`);
      return pts.length ? `<polyline class="lt-line ${sr.cls}" points="${pts.join(' ')}"/>` : '';
    })
    .join('');
  // The pass criterion: what stays under this line passes.
  const limitLine = limit == null ? '' : `<line class="lt-limit" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(limit)}" y2="${y(limit)}"/><text class="lt-axis lt-limit-text" x="${PAD.l + 4}" y="${y(limit) - 5}">${esc(t('lt.chart.limit', { limit: fmt(limit) }))}</text>`;
  const legend = series.length > 1 ? el('div', { className: 'lt-legend' }, series.map((sr) => el('span', { className: sr.cls }, [el('i'), sr.label]))) : null;
  const wrap = el('figure', { className: 'lt-chart' }, [el('figcaption', { textContent: title }), legend].filter(Boolean));
  const plot = el('div', { className: 'lt-plot' });
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">${grid}${ticks}${limitLine}${lines}<line class="lt-cross" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/></svg>`;
  const tip = el('div', { className: 'lt-tip', hidden: true });
  plot.append(tip);
  const cross = plot.querySelector('.lt-cross');
  // Hover: the nearest second, a crosshair and every number of that second.
  plot.addEventListener('pointermove', (e) => {
    const box = plot.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const sec = Math.round(1 + ((sx - PAD.l) / (W - PAD.l - PAD.r)) * Math.max(1, total - 1));
    const p = tl[Math.max(0, Math.min(tl.length - 1, sec - 1))];
    if (!p) return;
    cross.setAttribute('x1', x(p.t));
    cross.setAttribute('x2', x(p.t));
    cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.textContent = t('lt.tip', { t: p.t, users: p.users, requests: int(p.requests), errors: int(p.errors), p50: ms(p.p50), p95: ms(p.p95) });
    const left = (x(p.t) / W) * box.width;
    tip.style.left = `${Math.min(Math.max(left + 12, 0), box.width - tip.offsetWidth - 4)}px`;
  });
  plot.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
  wrap.append(plot);
  return wrap;
}

/* ---------- Per step (JMeter's Aggregate Report), errors, requests to look at ---------- */

function codesText(codes) {
  return Object.entries(codes || {})
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${/^\d+$/.test(k) ? k : t(`lt.err.${k}`) === `lt.err.${k}` ? k : t(`lt.err.${k}`)} × ${int(n)}`)
    .join(' · ');
}

function aggregateTable(s) {
  const p95Limit = s.config.criteria?.p95Ms;
  const cols = [
    ['lt.col.url', ''],
    ['lt.col.requests', 'num'],
    ['lt.col.errors', 'num'],
    ['lt.col.mean', 'num'],
    ['lt.col.min', 'num'],
    ['p50', 'num'],
    ['p90', 'num'],
    ['p95', 'num'],
    ['p99', 'num'],
    ['lt.col.max', 'num'],
    ['lt.col.rps', 'num'],
    ['lt.col.kbps', 'num'],
    ['APDEX', 'num'],
    ['lt.col.codes', ''],
  ];
  const head = el('tr', {}, cols.map(([c, cls]) => el('th', { className: cls, textContent: c.startsWith('lt.') ? t(c) : c })));
  const num = (text, extra = '') => el('td', { className: `num${extra}`, textContent: text });
  const row = (label, sub, e, { cls = '', title, judge = true } = {}) =>
    el('tr', { className: cls, title }, [
      el('td', { className: 'sc-url' }, [label, sub ? el('small', { textContent: sub }) : null]),
      num(int(e.requests)),
      num(e.requests ? `${int(e.errors)} (${pct(e.errorRate)})` : '–', e.errors ? ' lt-err' : ''),
      num(ms(e.meanMs)),
      num(ms(e.minMs)),
      num(ms(e.p50)),
      num(ms(e.p90)),
      num(ms(e.p95), judge && p95Limit != null && e.p95 > p95Limit ? ' lt-err' : ''),
      num(ms(e.p99)),
      num(ms(e.maxMs)),
      num(e.rps === null ? '–' : dec(e.rps)),
      num(e.kbps === null ? '–' : dec(e.kbps)),
      num(e.requests ? apdexText(e.apdex) : '–'),
      el('td', { className: 'lt-codes', textContent: codesText(e.codes) }),
    ]);
  const body = s.endpoints.map((e) =>
    row(el('span', {}, [el('span', { className: 'lt-method', textContent: e.method }), ` ${e.name.startsWith(`${e.method} `) ? e.name.slice(e.method.length + 1) : e.name}`, e.once ? el('span', { className: 'bchk-chip muted lt-once', textContent: t('lt.once') }) : null]), s.mode === 'scenario' || e.name !== `${e.method} ${pathOf(e.url)}` ? e.url : '', e),
  );
  if (s.iterations && s.endpoints.length > 1) body.push(row(el('em', { textContent: t('lt.iteration') }), '', s.iterations, { cls: 'lt-iteration', title: t('lt.iterationTitle'), judge: false }));
  if (s.endpoints.length > 1) body.push(row(el('strong', { textContent: t('lt.total') }), '', s.total, { cls: 'lt-total' }));
  return el('table', { className: 'sc-table lt-table' }, [el('thead', {}, head), el('tbody', {}, body)]);
}

function errorsTable(s) {
  const head = el('tr', {}, [
    el('th', { textContent: t('lt.errCol.type') }),
    el('th', { textContent: t('lt.errCol.step') }),
    el('th', { className: 'num', textContent: t('lt.errCol.count') }),
    el('th', { className: 'num', textContent: t('lt.errCol.ofErrors') }),
    el('th', { className: 'num', textContent: t('lt.errCol.ofAll') }),
  ]);
  const rows = s.errors.map((e) =>
    el('tr', {}, [
      el('td', { className: 'lt-err', textContent: failText(s.config, e.step, e.key) }),
      el('td', { textContent: stepTitle(s.config, e.step) }),
      el('td', { className: 'num', textContent: int(e.count) }),
      el('td', { className: 'num', textContent: pct(e.ofErrors) }),
      el('td', { className: 'num', textContent: pct(e.ofAll) }),
    ]),
  );
  return el('table', { className: 'sc-table lt-table' }, [el('thead', {}, head), el('tbody', {}, rows)]);
}

function samplesTable(s) {
  const head = el('tr', {}, [
    el('th', { textContent: '' }),
    el('th', { textContent: t('lt.errCol.step') }),
    el('th', { className: 'num', textContent: 'HTTP' }),
    el('th', { className: 'num', textContent: 'ms' }),
    el('th', { textContent: '' }),
    el('th', { className: 'num', textContent: t('lt.sampleCol.when') }),
    el('th', { className: 'num', textContent: t('lt.sampleCol.user') }),
  ]);
  const id = s.id;
  const rows = s.samples.map((x) => {
    const tr = el('tr', { title: t('ls.open') }, [
      el('td', {}, okChip(x)),
      el('td', { textContent: stepTitle(s.config, x.step) }),
      el('td', { className: 'num', textContent: x.status ?? '–' }),
      el('td', { className: 'num', textContent: x.ms === null ? '–' : int(x.ms) }),
      el('td', { className: 'lt-err', textContent: x.fail ? failText(s.config, x.step, x.fail) : '' }),
      el('td', { className: 'num', textContent: dec(x.t) }),
      el('td', { className: 'num', textContent: `#${x.user}` }),
    ]);
    tr.addEventListener('click', async () => {
      try {
        openSample(await api(`/loadtest/${id}/sample/${x.n}`), s.config);
      } catch (err) {
        toast(err.message);
      }
    });
    return tr;
  });
  return el('table', { className: 'sc-table lt-samples' }, [el('thead', {}, head), el('tbody', {}, rows)]);
}
