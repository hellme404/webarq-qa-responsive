/* Performa module, Load test tab: many simulated users send HTTP requests (pages and API calls) to one
 * site for a few minutes; the server measures requests per second, response times, APDEX and errors,
 * second by second and per request (server/loadtest.js). The form follows JMeter: a thread group (users,
 * ramp-up, loops) and HTTP requests in order (public/scenario.js), or a list of many URLs. Drawn inside the Performa module (public/perf.js). */

import { t, addStrings, getLang } from './i18n.js';
import { icon, iconText } from './icons.js';
import { resultHero, resultTile, barTrack, emptyNote } from './result-parts.js';
import { el, toast, serverFetch, historyList, keepFresh, hostOf } from './dom.js';
import { loadAuth, startExtras, usesLogins } from './logins.js';
import { explainVerdict } from './load-verdict.js';
import { reportButton, reportPart } from './report-html.js';
import { readJmx, csvWithHeader } from './jmx.js';
import { formLibrary, askPlanName, askOverwritePlan, planTitle, plainForm, formPrint, rememberSecrets, fillSecrets, forgetSecrets, openSecrets } from './load-projects.js';
import { requestEditor, dataEditor, trial, panel, scenarioState, scenarioBody, scenarioCount, fullUrl, newStep, sampleModal, bytesText, failText, stepTitle, okChip, testData, setTestData } from './scenario.js';

addStrings({
  en: {
    'lt.jmx.lead': 'Already have a JMeter test plan? Choose the .jmx file, together with its CSV file if it has one, or drop them on this card.',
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
    'lt.limits': ({ users, min, rate, p95 }) => `At most ${users} users and ${min} minutes. The test stops by itself when more than ${rate} % of the requests fail; with Infinite also when p95 is over ${p95} s. With loops a slow page does not stop it: every page is measured.`,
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
    'lt.new': 'New load test',
    'lt.reportTitle': 'Load test report',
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
    'lt.why.topError': ({ what, where, n, errors }) => `Most common error: ${what} in ${where}, ${n} of ${errors} errors. All of them are in the Errors tab.`,
    'lt.why.slow': 'Ask the developer to check page caching, database queries and the load on the server. The time runs until the HTML or API answer has arrived, without images and scripts; the network between the QA server and the site is part of it.',
    'lt.why.server': 'The server failed while making the page. Ask the developer to look in the application log at the time of this test.',
    'lt.why.notFound': 'The page was not found. Check the URL of that request.',
    'lt.why.login': 'The server asks for a login or the session has expired. Check the test account, the Login menu and the order of the requests.',
    'lt.why.blocked': 'The server or its firewall refused the requests. Ask for the QA server to be allowed, then run the test again.',
    'lt.why.refused': 'The server did not accept the request. Check the method, parameters, headers and body.',
    'lt.why.check': 'There was an answer, but not the one asked for under Check response or Take values. Click a failed request in the All requests tab to see the answer.',
    'lt.why.timeout': 'The server did not answer in time. Try again with fewer users to find out how many it can take.',
    'lt.why.network': 'The connection failed before there was an answer. Check that the site is up and can be reached from the QA server.',
    'lt.why.few': ({ n }) => `This test had only ${n} request${n === 1 ? '' : 's'}, so one slow answer decides the result. Run it again with more loops, for example 10, to be more certain.`,
    'lt.verdict.sofar': 'so far',
    'lt.verdict.partial': 'stopped before the end',
    'lt.check.apdex': ({ value, limit }) => `APDEX ${value} (≥ ${limit})`,
    'lt.check.noP95': 'Response time: no answer to measure',
    'lt.check.stopped': 'The test ran to the end: no, it stopped by itself',
    'lt.chart.rps': 'Requests per second',
    'lt.chart.p95': 'Response time p95',
    'lt.chart.ok': 'Answered',
    'lt.chart.err': 'Errors',
    'lt.chart.empty': 'The first second is being measured…',
    'lt.tip': ({ t: s, users, requests, errors, p50, p95 }) => `Second ${s} · ${users} users\n${requests} requests · ${errors} errors\np50 ${p50} · p95 ${p95}`,
    'lt.res.users': ({ n }) => `${n} user${n === 1 ? '' : 's'}`,
    'lt.res.first': 'Waiting for the first answers…',
    'lt.res.noErrors': 'No errors: every request got a good answer.',
    'lt.res.nothing': 'Nothing here yet',
    'lt.meter.p95': 'Response time',
    'lt.meter.p95Note': '95 % of the requests were answered within this time (p95).',
    'lt.meter.errors': 'Failed requests',
    'lt.meter.errorsNote': 'The share of requests without a good answer.',
    'lt.meter.limit': ({ limit }) => `limit ${limit}`,
    'lt.meter.ok': 'within the limit',
    'lt.meter.over': 'over the limit',
    'lt.meter.times': ({ n }) => `${n}× the limit`,
    'lt.stat.requests': 'Requests',
    'lt.stat.requestsNote': ({ ok, bad }) => `${ok} good, ${bad} failed`,
    'lt.stat.rps': 'Requests per second',
    'lt.stat.rpsNote': 'average over the whole test',
    'lt.stat.p50': 'Usual response time (p50)',
    'lt.stat.p50Note': 'half of the answers came within this time',
    'lt.stat.p99': 'Slowest answers (p99)',
    'lt.stat.p99Note': '99 % came within this time',
    'lt.stat.apdex': 'User satisfaction (APDEX)',
    'lt.apdex.excellent': 'excellent',
    'lt.apdex.good': 'good',
    'lt.apdex.fair': 'fair',
    'lt.apdex.poor': 'poor',
    'lt.apdex.bad': 'very poor',
    'lt.tab.chart': 'Response times',
    'lt.ask.chart': 'How fast did the site answer?',
    'lt.tab.chartStatus': ({ p95 }) => `95 % within ${p95}`,
    'lt.tab.requests': 'Per page',
    'lt.ask.requests': 'What is the load time of each page?',
    'lt.tab.requestsFine': 'all fine',
    'lt.tab.requestsBad': ({ slow, failing }) => [slow && `${slow} too slow`, failing && `${failing} with errors`].filter(Boolean).join(', '),
    'lt.tab.errors': 'Errors',
    'lt.ask.errors': 'What went wrong?',
    'lt.tab.errorsFine': 'no errors',
    'lt.tab.errorsBad': ({ pct }) => `${pct} of the requests`,
    'lt.tab.samples': 'All requests',
    'lt.ask.samples': 'What did the server answer?',
    'lt.tab.samplesStatus': ({ n }) => `${n} response${n === '1' ? '' : 's'} to open`,
    'lt.spread': 'From the fastest to the slowest answer',
    'lt.spreadLead': 'The time until the HTML or API answer has arrived, over all requests.',
    'lt.spread.min': 'Fastest',
    'lt.spread.p50': '50 % within',
    'lt.spread.p90': '90 % within',
    'lt.spread.p95': '95 % within',
    'lt.spread.p99': '99 % within',
    'lt.spread.max': 'Slowest',
    'lt.spread.limit': ({ limit }) => `limit ${limit}, for the 95 % row`,
    'lt.chart.short': 'The charts per second need a test of at least 3 seconds. Add loops or users to see them.',
    'lt.aggregateLead': 'The figures of JMeter\'s Aggregate Report; times in milliseconds. A 95% Line in red is over the limit.',
    'lt.sortHint': 'Click a heading to sort.',
    'lt.graph': ({ metric }) => `${metric} per page (ms)`,
    'lt.graph.metric': 'Figure in the graph',
    'lt.sort': 'Sort',
    'lt.cols.all': 'All columns',
    'lt.cols.less': 'Fewer columns',
    'lt.errorsLead': 'Grouped by kind of error and request, the most common first.',
    'lt.samples': 'All requests',
    'lt.samplesLead': 'Every request that was sent, in the order the answers came. Click one for its response, the request and the values taken (JMeter: View Results Tree).',
    'lt.log.open': 'View response',
    'lt.log.notKept': 'not kept',
    'lt.log.notKeptTitle': 'The room for responses was full. The first good answer to each request and the failures go first.',
    'lt.log.room': ({ all, lines, responses }) => `${all === lines ? `All ${lines} requests are listed` : `${lines} of ${all} requests are listed`}; the response is kept for ${responses} of them. There is a limit so that the test itself is not slowed down.`,
    'lt.log.few': 'This result is from before every request was kept: only a few examples can be opened. Run the test again to see them all.',
    'lt.log.old': 'The server still runs the version before this list. Restart the dashboard, then run the test again.',
    'lt.log.allSteps': 'All requests',
    'lt.log.allUsers': 'All users',
    'lt.log.user': ({ n }) => `User ${n}`,
    'lt.log.result': 'Result',
    'lt.log.all': 'All',
    'lt.log.ok': 'OK',
    'lt.log.fail': 'Failed',
    'lt.log.none': 'No request matches this choice.',
    'lt.log.page': ({ from, to, total }) => `${from}–${to} of ${total}`,
    'lt.log.at': ({ i, total }) => `${i} of ${total} on this page`,
    'lt.log.prev': 'Previous',
    'lt.log.next': 'Next',
    'lt.log.show': 'View requests',
    'lt.log.col.t': 'Second',
    'lt.log.col.user': 'User',
    'lt.log.col.loop': 'Loop',
    'lt.log.col.step': 'Request',
    'lt.log.col.status': 'Status',
    'lt.log.col.ms': 'Time',
    'lt.log.col.bytes': 'Size',
    'lt.log.col.response': 'Response',
    'lt.aggregate': 'Load time per page',
    'lt.col.url': 'Page or request',
    'lt.col.codes': 'Answers',
    'lt.once': 'once',
    'lt.iteration': 'One loop (all requests)',
    'lt.iterationTitle': 'All the requests of one user from first to last, without the pauses (JMeter: Transaction Controller). An error is a loop with a failed request.',
    'lt.errors': 'Errors',
    'lt.errCol.type': 'Type of error',
    'lt.errCol.step': 'Request',
    'lt.errCol.count': 'Count',
    'lt.errCol.ofErrors': '% of errors',
    'lt.errCol.ofAll': '% of requests',
    'lt.useAgain': 'Open in the form',
    'lt.useAgainTitle': 'Fill the form with all URLs and settings of this test',
    'lt.needSecret': ({ where }) => `${where}: type the password or token again where it says •••.`,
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
    'err.load_sample_gone': 'The response of this request is not kept.',
  },
  id: {
    'lt.jmx.lead': 'Sudah punya test plan JMeter? Pilih file .jmx, bersama file CSV-nya bila ada, atau tarik ke kartu ini.',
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
    'lt.limits': ({ users, min, rate, p95 }) => `Paling banyak ${users} pengguna dan ${min} menit. Tes berhenti sendiri bila lebih dari ${rate} % request gagal; dengan Infinite juga bila p95 lebih dari ${p95} detik. Dengan putaran, halaman yang lambat tidak menghentikan tes: semua halaman diukur.`,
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
    'lt.new': 'Load test baru',
    'lt.reportTitle': 'Laporan load test',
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
    'lt.why.topError': ({ what, where, n, errors }) => `Error terbanyak: ${what} di ${where}, ${n} dari ${errors} error. Semuanya ada di tab Error.`,
    'lt.why.slow': 'Minta developer memeriksa cache halaman, query database, dan beban server. Waktunya dihitung sampai HTML atau jawaban API selesai diterima, tanpa gambar dan script; jaringan antara server QA dan situs ikut terhitung.',
    'lt.why.server': 'Server gagal saat membuat halaman. Minta developer melihat log aplikasi pada jam tes ini.',
    'lt.why.notFound': 'Halamannya tidak ditemukan. Periksa URL request tersebut.',
    'lt.why.login': 'Server meminta login, atau sesinya sudah habis. Periksa akun uji, menu Login, dan urutan request.',
    'lt.why.blocked': 'Server atau firewall-nya menolak request. Minta agar server QA diizinkan, lalu ulangi tes.',
    'lt.why.refused': 'Server tidak menerima request-nya. Periksa metode, parameter, header, dan body.',
    'lt.why.check': 'Ada jawaban, tetapi tidak sesuai dengan yang diminta di Cek respons atau Ambil nilai. Klik request yang gagal di tab Semua request untuk melihat jawabannya.',
    'lt.why.timeout': 'Server tidak menjawab tepat waktu. Coba lagi dengan pengguna lebih sedikit untuk tahu berapa yang sanggup dilayani.',
    'lt.why.network': 'Koneksi gagal sebelum ada jawaban. Pastikan situsnya menyala dan bisa dibuka dari server QA.',
    'lt.why.few': ({ n }) => `Tes ini hanya ${n} request, jadi satu jawaban lambat sudah menentukan hasilnya. Ulangi dengan putaran lebih banyak, misalnya 10, supaya lebih pasti.`,
    'lt.verdict.sofar': 'sementara',
    'lt.verdict.partial': 'dihentikan sebelum selesai',
    'lt.check.apdex': ({ value, limit }) => `APDEX ${value} (≥ ${limit})`,
    'lt.check.noP95': 'Waktu respons: tidak ada jawaban yang bisa diukur',
    'lt.check.stopped': 'Tes berjalan sampai selesai: tidak, berhenti sendiri',
    'lt.chart.rps': 'Request per detik',
    'lt.chart.p95': 'Waktu respons p95',
    'lt.chart.ok': 'Dijawab',
    'lt.chart.err': 'Error',
    'lt.chart.empty': 'Detik pertama sedang diukur…',
    'lt.tip': ({ t: s, users, requests, errors, p50, p95 }) => `Detik ${s} · ${users} pengguna\n${requests} request · ${errors} error\np50 ${p50} · p95 ${p95}`,
    'lt.res.users': ({ n }) => `${n} pengguna`,
    'lt.res.first': 'Menunggu jawaban pertama…',
    'lt.res.noErrors': 'Tidak ada error: semua request dijawab dengan baik.',
    'lt.res.nothing': 'Belum ada isinya',
    'lt.meter.p95': 'Waktu respons',
    'lt.meter.p95Note': '95 % request dijawab dalam waktu ini (p95).',
    'lt.meter.errors': 'Request gagal',
    'lt.meter.errorsNote': 'Bagian request yang tidak dijawab dengan baik.',
    'lt.meter.limit': ({ limit }) => `batas ${limit}`,
    'lt.meter.ok': 'di dalam batas',
    'lt.meter.over': 'melewati batas',
    'lt.meter.times': ({ n }) => `${n}× batas`,
    'lt.stat.requests': 'Request',
    'lt.stat.requestsNote': ({ ok, bad }) => `${ok} berhasil, ${bad} gagal`,
    'lt.stat.rps': 'Request per detik',
    'lt.stat.rpsNote': 'rata-rata selama tes',
    'lt.stat.p50': 'Waktu respons umum (p50)',
    'lt.stat.p50Note': 'separuh jawaban datang dalam waktu ini',
    'lt.stat.p99': 'Jawaban paling lambat (p99)',
    'lt.stat.p99Note': '99 % datang dalam waktu ini',
    'lt.stat.apdex': 'Kepuasan pengguna (APDEX)',
    'lt.apdex.excellent': 'sangat baik',
    'lt.apdex.good': 'baik',
    'lt.apdex.fair': 'cukup',
    'lt.apdex.poor': 'kurang',
    'lt.apdex.bad': 'sangat kurang',
    'lt.tab.chart': 'Waktu respons',
    'lt.ask.chart': 'Seberapa cepat situs menjawab?',
    'lt.tab.chartStatus': ({ p95 }) => `95 % dalam ${p95}`,
    'lt.tab.requests': 'Per halaman',
    'lt.ask.requests': 'Berapa load time tiap halaman?',
    'lt.tab.requestsFine': 'semua baik',
    'lt.tab.requestsBad': ({ slow, failing }) => [slow && `${slow} terlalu lambat`, failing && `${failing} ada error`].filter(Boolean).join(', '),
    'lt.tab.errors': 'Error',
    'lt.ask.errors': 'Apa yang salah?',
    'lt.tab.errorsFine': 'tidak ada error',
    'lt.tab.errorsBad': ({ pct }) => `${pct} dari semua request`,
    'lt.tab.samples': 'Semua request',
    'lt.ask.samples': 'Apa jawaban servernya?',
    'lt.tab.samplesStatus': '{n} respons bisa dibuka',
    'lt.spread': 'Dari jawaban tercepat sampai paling lambat',
    'lt.spreadLead': 'Waktu sampai jawaban HTML atau API diterima, dari semua request.',
    'lt.spread.min': 'Tercepat',
    'lt.spread.p50': '50 % dalam',
    'lt.spread.p90': '90 % dalam',
    'lt.spread.p95': '95 % dalam',
    'lt.spread.p99': '99 % dalam',
    'lt.spread.max': 'Paling lambat',
    'lt.spread.limit': ({ limit }) => `batas ${limit}, untuk baris 95 %`,
    'lt.chart.short': 'Grafik per detik butuh tes minimal 3 detik. Tambah putaran atau pengguna untuk melihatnya.',
    'lt.aggregateLead': 'Angka yang sama dengan Aggregate Report JMeter; waktu dalam milidetik. 95% Line berwarna merah berarti melewati batas.',
    'lt.sortHint': 'Klik judul kolom untuk mengurutkan.',
    'lt.graph': ({ metric }) => `${metric} per halaman (ms)`,
    'lt.graph.metric': 'Angka di grafik',
    'lt.sort': 'Urutkan',
    'lt.cols.all': 'Semua kolom',
    'lt.cols.less': 'Lebih sedikit kolom',
    'lt.errorsLead': 'Dikelompokkan per jenis error dan request, yang terbanyak di atas.',
    'lt.samples': 'Semua request',
    'lt.samplesLead': 'Setiap request yang dikirim, urut sesuai jawabannya datang. Klik salah satu untuk melihat respons, request, dan nilai yang diambil (JMeter: View Results Tree).',
    'lt.log.open': 'Lihat respons',
    'lt.log.notKept': 'tidak disimpan',
    'lt.log.notKeptTitle': 'Tempat untuk respons sudah penuh. Jawaban pertama yang berhasil untuk tiap request dan yang gagal didahulukan.',
    'lt.log.room': ({ all, lines, responses }) => `${all === lines ? `Semua ${lines} request tercatat` : `${lines} dari ${all} request tercatat`}; responsnya disimpan untuk ${responses} request. Dibatasi supaya tesnya sendiri tidak melambat.`,
    'lt.log.few': 'Hasil ini dari sebelum setiap request disimpan: hanya beberapa contoh yang bisa dibuka. Jalankan lagi tesnya untuk melihat semuanya.',
    'lt.log.old': 'Server masih memakai versi sebelum daftar ini ada. Restart dashboard, lalu jalankan lagi tesnya.',
    'lt.log.allSteps': 'Semua request',
    'lt.log.allUsers': 'Semua pengguna',
    'lt.log.user': 'Pengguna {n}',
    'lt.log.result': 'Hasil',
    'lt.log.all': 'Semua',
    'lt.log.ok': 'Berhasil',
    'lt.log.fail': 'Gagal',
    'lt.log.none': 'Tidak ada request yang cocok dengan pilihan ini.',
    'lt.log.page': '{from}–{to} dari {total}',
    'lt.log.at': '{i} dari {total} di halaman ini',
    'lt.log.prev': 'Sebelumnya',
    'lt.log.next': 'Berikutnya',
    'lt.log.show': 'Lihat request',
    'lt.log.col.t': 'Detik',
    'lt.log.col.user': 'Pengguna',
    'lt.log.col.loop': 'Putaran',
    'lt.log.col.step': 'Request',
    'lt.log.col.status': 'Status',
    'lt.log.col.ms': 'Waktu',
    'lt.log.col.bytes': 'Ukuran',
    'lt.log.col.response': 'Respons',
    'lt.aggregate': 'Load time per halaman',
    'lt.col.url': 'Halaman atau request',
    'lt.col.codes': 'Jawaban',
    'lt.once': 'sekali',
    'lt.iteration': 'Satu putaran (semua request)',
    'lt.iterationTitle': 'Semua request satu pengguna dari awal sampai akhir, tanpa jeda (JMeter: Transaction Controller). Error adalah putaran dengan request yang gagal.',
    'lt.errors': 'Error',
    'lt.errCol.type': 'Jenis error',
    'lt.errCol.step': 'Request',
    'lt.errCol.count': 'Jumlah',
    'lt.errCol.ofErrors': '% dari error',
    'lt.errCol.ofAll': '% dari request',
    'lt.useAgain': 'Buka di form',
    'lt.useAgainTitle': 'Isi form dengan semua URL dan pengaturan tes ini',
    'lt.needSecret': ({ where }) => `${where}: ketik ulang password atau token di bagian yang bertuliskan •••.`,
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
    'err.load_sample_gone': 'Respons request ini tidak disimpan.',
  },
});

const SESSION_KEY = 'wqa:load';
const FORM_KEY = 'wqa:load:form';

let ctx = { root: null, active: () => false, badge: () => {}, header: () => null, segmented: null };
let current = null;
let history = [];
let historyInfo = null; // how long the server keeps results
let fillSetup = null; // fills the history of the form on screen
let limits = null;
let pollTimer = null;
let view = null;
const JMX_MB = 5;
let plans = null; // load tests saved per project; null until the server has answered
let histProject = ''; // earlier results shown: '' all, '-' without a project, or the name of a project
let filled = null; // what filled the form last: { jmx, title(), notes(), needs(), before, data }, to show and to undo
let dataOpen = false; // the test data section stays closed until needed
let consent = false; // never remembered: asked again for every test
const form = loadForm();

/** An empty form. `saved`: the saved test in it, { id, rev, print }; `draft`: a name for it until then. */
function blankForm() {
  return { v: 2, kind: 'requests', urls: '', sitemap: '', users: 5, rampSec: 1, loops: 1, infinite: false, durationSec: 60, pauseSec: 0, passSec: 1, passErrorPct: 1, saved: null, draft: '', scenario: scenarioState() };
}

function loadForm() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}') || {};
  } catch {
    /* a broken entry: start again */
  }
  if (saved.v !== 2) saved = fromOldForm(saved);
  return {
    ...blankForm(),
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
  keepFresh(refreshHistory, ctx.active);
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) load(id, { quiet: true });
  else refreshHistory();
}

export function renderLoad() {
  view = null;
  draw();
  refreshHistory();
}

export const showLoadTest = (id) => load(id);
/** The form, unless a test is running: that one stays in view. */
export function showLoadForm() {
  if (!current || current.status === 'running') return;
  current = null;
  sessionStorage.removeItem(SESSION_KEY);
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

/** Read the history again. The list is filled in place: drawing the whole form would lose what is being typed. */
function refreshHistory() {
  Promise.all([api('/loadtests'), api('/loadplans').catch(() => null)])
    .then(([res, saved]) => {
      const next = saved ? saved.plans : plans;
      const same = JSON.stringify([res.tests, res.history, next]) === JSON.stringify([history, historyInfo, plans]);
      const first = !limits; // the form needs these
      history = res.tests;
      plans = next;
      historyInfo = res.history || null;
      limits = res.limits;
      if (first && ctx.active() && !current) return draw();
      if (same) return;
      if (current) view?.fillSaved();
      else fillSetup?.();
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
          form: plainForm(form), // to open it again from the result
          saved: savedPlan()?.id,
        },
      });
      keepSecrets(current.id, plainForm(form));
      consent = false;
      sessionStorage.setItem(SESSION_KEY, current.id);
      updateBadge();
      draw();
      refreshHistory(); // the new one on top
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
    const secret = openSecrets(form)[0];
    if (secret) return { text: t('lt.needSecret', secret), input: secret.step === null ? what.querySelector('textarea') : what.querySelectorAll('.lt-step-url')[secret.step] };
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
    if (attempt) attempt.button.disabled = !count.steps || openSecrets(form).length > 0;
    projects.update();
  }

  const projects = formProjects(redraw);
  const results = historyCard();
  fillSetup = () => (projects.fill(), results.fill());
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      ctx.header(t('lt.lead')),
      projects.library,
      el('div', { className: 'lp-work' }, [
        projects.bar,
        filled ? filledNote(redraw) : null,
        group,
        what,
        pass,
        el('section', { className: 'sc-card sc-form lt-launch' }, [
          consentRow,
          el('div', { className: 'sc-foot' }, [el('div', { className: 'pf-foot-notes' }, [limitsNote, loginsNote]), attempt?.button, start]),
          missing,
          attempt?.box,
        ]),
      ]),
      results.box,
    ]),
  );
  update();
}

/* ---------- Import from JMeter ---------- */

/** The button to choose a .jmx file. `acceptDrop(box)` lets the tester drop the file on that box as well. */
function importButton(redraw) {
  const file = el('input', { type: 'file', multiple: true, accept: '.jmx,.csv,.txt', hidden: true });
  file.addEventListener('change', async () => {
    const files = [...file.files];
    file.value = '';
    if (files.length && (await importJmx(files))) redraw();
  });
  const button = el('button', { type: 'button', className: 'btn small ghost has-ico', title: t('lt.jmx.lead'), onclick: () => file.click() }, iconText('upload', t('lt.jmx.pick')));
  const isFile = (e) => e.dataTransfer?.types.includes('Files');
  const acceptDrop = (box) => {
    box.append(file);
    box.addEventListener('dragover', (e) => {
      if (!isFile(e)) return;
      e.preventDefault();
      box.classList.add('over');
    });
    box.addEventListener('dragleave', (e) => !box.contains(e.relatedTarget) && box.classList.remove('over'));
    box.addEventListener('drop', async (e) => {
      if (!isFile(e)) return;
      e.preventDefault();
      box.classList.remove('over');
      if (await importJmx([...e.dataTransfer.files])) redraw();
    });
  };
  return { button, acceptDrop };
}

/** What filled the form, what is still to check, and the way back to what was in it before. */
function filledNote(redraw) {
  const { jmx, title, notes, before, data } = filled;
  const undo = () => {
    Object.assign(form, before);
    setTestData(data);
    filled = null;
    toast(t('lt.jmx.undone'), 'info');
    redraw();
  };
  const list = notes();
  return el('section', { className: 'lt-filled', role: 'status' }, [
    el('div', { className: 'sc-row' }, [
      el('strong', { textContent: title() }),
      el('button', { type: 'button', className: 'btn small ghost', textContent: t(jmx ? 'lt.jmx.undo' : 'lp.back'), onclick: undo }),
      el('button', { type: 'button', className: 'btn small ghost', textContent: t('lt.jmx.close'), onclick: () => ((filled = null), redraw()) }),
    ]),
    list.length ? el('h4', { textContent: t(jmx ? 'lt.jmx.notes' : 'lp.check') }) : jmx ? el('p', { className: 'sc-note', textContent: t('lt.jmx.clean') }) : null,
    list.length ? el('ul', {}, list.map((n) => el('li', { textContent: n }))) : null,
  ]);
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
  Object.assign(form, numbers, { kind: 'requests', saved: null, draft: plan.name.replace(/\.[^.]*$/, ''), scenario: scenarioState(scenario) });
  filled = { jmx: true, title: () => t('lt.jmx.done', { name: plan.name, n: scenario.steps.length }), notes: () => notes.map(jmxNote), needs: () => !!scenario.dataName && !testData(), before, data };
  return true;
}

/* ---------- Saved per project (load-projects.js) ---------- */

/** The saved test in the form, as the server knows it now; null when there is none (any more). */
const savedPlan = () => (form.saved && plans?.find((p) => p.id === form.saved.id)) || null;
const projectNames = () => [...new Set((plans || []).map((p) => p.project))];
/** The saved test a result belongs to: started from it, or saved from the result. */
const planOf = (h) => plans?.find((p) => p.id === h.saved?.id || p.runs.includes(h.id)) || null;
const projectOf = (h) => planOf(h)?.project || h.saved?.project || '';

/** What the server left out of the form it keeps with a result stays in this browser. */
const keepSecrets = (id, raw) => api(`/loadtest/${id}/form`).then((res) => rememberSecrets(id, raw, res.form)).catch(() => {});

/** A form from the server as the form on screen has it, with the secrets this browser knows. */
function formFrom(key, kept) {
  const got = fillSecrets(key, kept);
  const next = { ...blankForm(), ...got, scenario: scenarioState(got.scenario) };
  for (const { step } of openSecrets(next)) if (step !== null) next.scenario.steps[step].open = true;
  return next;
}

const isBlank = (f) => !(f.kind === 'list' ? parseUrls(f.urls).length : scenarioCount(f.scenario).steps);
const isDirty = (f) => !!f.saved && f.saved.print !== formPrint(f);

/** Puts another form on screen. It says so only when there is something to do about it: a part to fill in,
 * or work that was not saved, which can be brought back. `always`: say what was opened anyway. */
function fillForm(next, title, { cut = [], always = false } = {}) {
  const lost = !isBlank(form) && (!savedPlan() || isDirty(form));
  const before = structuredClone(form);
  const data = testData();
  const csv = next.kind === 'requests' ? next.scenario.dataName : '';
  if (data && data.name !== csv) setTestData(null);
  Object.assign(form, next);
  if (csv && !testData()) dataOpen = true;
  const notes = () => [
    ...(cut.length ? [t('lp.note.cut', { list: cut.join(', ') })] : []),
    ...openSecrets(form).map((s) => t('lp.note.secret', s)),
    ...(csv && !testData() ? [t('lp.note.csv', { file: csv })] : []),
  ];
  const needs = () => notes().length > 0;
  filled = always || lost || needs() ? { title, notes, needs, before, data } : null;
  consent = false;
  saveForm();
}

async function openPlan(p) {
  const plan = await api(`/loadplans/${p.id}`);
  const next = formFrom(plan.id, plan.form);
  next.saved = { id: plan.id, rev: plan.rev, print: formPrint(next) };
  fillForm(next, () => t('lp.opened', { what: planTitle(plan) }));
}

/** Every URL and setting of an earlier result, back in the form. */
async function openResult(s) {
  const { form: kept, cut } = await api(`/loadtest/${s.id}/form`);
  const next = formFrom(s.id, kept);
  const plan = planOf(s) && (await api(`/loadplans/${planOf(s).id}`).catch(() => null));
  next.saved = plan ? { id: plan.id, rev: plan.rev, print: formPrint(formFrom(plan.id, plan.form)) } : null;
  const what = `${plan ? planTitle(plan) : hostOf(s.origin, s.origin)} · ${timeLabel(s.createdAt)}`;
  fillForm(next, () => t('lp.opened', { what }), { cut, always: true });
  current = null;
  sessionStorage.removeItem(SESSION_KEY);
  updateBadge();
  draw();
  refreshHistory();
  ctx.root.scrollTop = 0;
}

async function planSaved(plan) {
  plans = (await api('/loadplans')).plans;
  toast(t('lp.saved', { what: planTitle(plan) }), 'info');
}

/** After saving the form: it is the saved test from now on. */
async function formSaved(plan, raw) {
  rememberSecrets(plan.id, raw, plan.form);
  form.saved = { id: plan.id, rev: plan.rev, print: formPrint(form) };
  if (filled && !filled.needs()) filled = null; // saved: nothing left to say about where it came from
  saveForm();
  await planSaved(plan);
}

const siteOf = (url) => hostOf(fullUrl(url || ''), '');

/** The dialog to save the form `raw` as a new test. The name and the project are filled in already: the
 * project that has tests of this site, or else the site. */
function askNewPlan(raw, { name = '', project = '', notes = [], onSave }) {
  const urls = raw.kind === 'list' ? parseUrls(raw.urls) : raw.scenario.steps.map((s) => s.url.trim()).filter(Boolean);
  const site = siteOf(urls[0]);
  const base = name || t('lp.suggest', { n: urls.length, users: raw.users ?? '?' });
  const taken = (x) => plans?.some((p) => p.name.toLowerCase() === x.toLowerCase());
  let free = base;
  for (let i = 2; taken(free); i++) free = `${base} (${i})`;
  const length = raw.infinite ? { durationSec: raw.durationSec } : { loops: raw.loops };
  askPlanName({
    title: t('lp.saveTitle'),
    value: { name: free, project: project || (site && plans?.find((p) => siteOf(p.first) === site)?.project) || site },
    projects: projectNames(),
    about: [t('lp.requests', { n: urls.length }), t('lp.users', { n: raw.users ?? '?' }), length.loops || length.durationSec ? lengthText(length) : ''].filter(Boolean).join(', '),
    notes,
    secrets: true,
    onSave,
  });
}

function formProjects(redraw) {
  const done = () => (redraw(), refreshHistory());
  const act = (fn) => async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      toast(err.message);
    }
  };
  const jmx = importButton(redraw);
  const parts = formLibrary({
    get: () => ({ plans, current: savedPlan(), dirty: isDirty(form), blank: isBlank(form), draft: form.draft }),
    importButton: jmx.button,
    lastRun: (p) => {
      const h = history.find((x) => planOf(x)?.id === p.id && x.status !== 'running');
      return h ? { time: timeLabel(h.createdAt), level: h.verdict || '', text: h.verdict ? t(`lt.histVerdict.${h.verdict}`) : '' } : null;
    },
    length: (p) => (p.loops || p.durationSec ? lengthText(p) : ''),
    onOpen: act(async (p) => (await openPlan(p), redraw())),
    onRename: (p) => askPlanName({ title: t('lp.rename'), value: p, projects: projectNames(), onSave: async (label) => (await planSaved(await api(`/loadplans/${p.id}`, { method: 'PUT', body: label })), done()) }),
    onDelete: async (p) => {
      await api(`/loadplans/${p.id}`, { method: 'DELETE' });
      forgetSecrets(p.id);
      if (form.saved?.id === p.id) form.draft = p.name;
      plans = plans.filter((x) => x.id !== p.id);
      done();
    },
    onSave: act(async () => {
      const raw = plainForm(form);
      const now = savedPlan();
      const put = (force) => api(`/loadplans/${now.id}`, { method: 'PUT', body: { form: raw, base: form.saved.rev, force } });
      const plan = await put(false).catch(async (err) => {
        if (err.body?.code !== 'load_plan_conflict') throw err;
        return (await askOverwritePlan(now.name)) ? put(true) : null;
      });
      if (!plan) return;
      await formSaved(plan, raw);
      done();
    }),
    onSaveAs: () => {
      const raw = plainForm(form);
      askNewPlan(raw, {
        name: savedPlan()?.name || form.draft,
        project: savedPlan()?.project,
        onSave: async (label) => (await formSaved(await api('/loadplans', { method: 'POST', body: { ...label, form: raw } }), raw), done()),
      });
    },
    onNew: () => {
      fillForm(blankForm(), () => t('lp.emptied'));
      redraw();
      ctx.root.querySelector('.lt-step-url')?.focus();
    },
  });
  jmx.acceptDrop(parts.library);
  return parts;
}

/** Save the URLs and settings of a result, also one from before projects existed. */
async function saveResult(s) {
  const { form: kept, cut } = await api(`/loadtest/${s.id}/form`);
  const raw = plainForm(formFrom(s.id, kept));
  askNewPlan(raw, {
    notes: cut.length ? [t('lp.cutNote', { list: cut.join(', ') })] : [],
    onSave: async (label) => {
      const plan = await api('/loadplans', { method: 'POST', body: { ...label, form: raw, run: s.id } });
      rememberSecrets(plan.id, raw, plan.form);
      // The form this test was started from is the saved test now.
      if (!savedPlan() && formPrint(form) === formPrint(formFrom(plan.id, plan.form))) {
        form.saved = { id: plan.id, rev: plan.rev, print: formPrint(form) };
        saveForm();
      }
      await planSaved(plan);
      view?.fillSaved();
      refreshHistory();
    },
  });
}

/** Why a saved test did not pass, in a word or two. */
function histWhy(h) {
  if (h.status === 'stopped') return t('lt.histWhy.stopped');
  // Tests saved before the criteria were kept with the list: the usual ones applied.
  const failed = h.failed || [limits && h.p95 > limits.passP95Ms && 'p95', limits && h.errorRate * 100 > limits.passErrorPct && 'errors'];
  return [failed.includes('p95') && h.p95 !== null ? t('lt.histWhy.slow') : '', failed.includes('errors') ? t('lt.histWhy.errors') : ''].filter(Boolean).join(', ');
}

/** The card with earlier results; with saved tests, a choice of project above it. */
function historyCard() {
  const box = el('div', { className: 'sc-history' });
  const pick = el('select', { ariaLabel: t('lp.filter'), title: t('lp.filter'), onchange: () => ((histProject = pick.value), fillHistory(box)) });
  let shown = '';
  const fill = () => {
    const names = projectNames();
    if (histProject && histProject !== '-' && !names.includes(histProject)) histProject = '';
    pick.hidden = !names.length;
    const now = JSON.stringify([names, histProject]);
    if (now !== shown) pick.replaceChildren(...[['', t('lp.all')], ...names.map((n) => [n, n]), ['-', t('lp.none')]].map(([value, textContent]) => el('option', { value, textContent, selected: value === histProject })));
    shown = now;
    fillHistory(box);
  };
  fill();
  return { box: el('section', { className: 'sc-card' }, [el('div', { className: 'lt-head lp-hist-head' }, [el('h3', { className: 'has-ico' }, iconText('history', t('lt.history'))), pick]), box]), fill };
}

function fillHistory(box) {
  const picked = histProject && plans?.length;
  historyList(box, {
    items: picked ? history.filter((h) => projectOf(h) === (histProject === '-' ? '' : histProject)) : history,
    activeId: current?.id,
    info: historyInfo,
    empty: t(picked && history.length ? 'lp.noResults' : 'lt.noHistory'),
    render: (h) => [
      el('strong', { textContent: h.origin }),
      el('small', { textContent: timeLabel(h.createdAt) }),
      el('small', { textContent: t('lt.histItem', { users: h.users, s: lengthText(h), p95: ms(h.p95), err: pct(h.errorRate) }) }),
      h.verdict && h.status !== 'running'
        ? el('small', { className: `bchk-chip ${h.verdict}`, textContent: [t(`lt.histVerdict.${h.verdict}`), h.verdict === 'fail' ? histWhy(h) : ''].filter(Boolean).join(': ') })
        : el('small', { textContent: h.status === 'running' ? '…' : h.status === 'done' ? '' : h.status === 'cancelled' ? t('lt.cancelled') : '!' }),
      planOf(h) || h.saved ? el('small', { className: 'lp-tag', textContent: planTitle(planOf(h) || h.saved) }) : null,
    ].filter(Boolean),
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

const TABS = ['requests', 'chart', 'errors', 'samples'];
const ui = { id: null, tab: 'requests', allCols: false, metric: 'meanMs', sort: null, log: { step: '', result: '', user: '', from: 0 } }; // sort: { key, up }, null = the order of the test; log: what the list of requests shows

function statusText(s) {
  if (s.status === 'running' && s.loops) return t('lt.runningLoops', { done: s.loops.done, total: s.loops.total, s: s.elapsedSec, users: s.active });
  if (s.status === 'running') return t('lt.running', { s: Math.min(s.elapsedSec, s.config.durationSec), total: s.config.durationSec, users: s.active });
  if (s.status === 'done') return t('lt.done');
  if (s.status === 'cancelled') return t('lt.cancelled');
  return t(`lt.stop.${s.stop?.code || 'internal'}`, s.stop?.params || {});
}

function buildResults(s) {
  if (ui.id !== s.id) Object.assign(ui, { id: s.id, tab: s.endpoints.length > 1 ? 'requests' : 'chart', sort: null, log: { step: '', result: '', user: '', from: 0 } });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/loadtest/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el(
    'button',
    {
      type: 'button',
      className: 'btn primary has-ico',
      onclick: () => {
        current = null;
        sessionStorage.removeItem(SESSION_KEY);
        updateBadge();
        draw();
        refreshHistory();
      },
    },
    iconText('play', t('lt.new')),
  );
  const report = reportButton(() => loadReport(current));
  const busy = (fn) => async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      await fn(current);
    } catch (err) {
      toast(err.message);
    } finally {
      b.disabled = false;
    }
  };
  const useAgain = el('button', { type: 'button', className: 'btn', textContent: t('lt.useAgain'), title: t('lt.useAgainTitle'), onclick: busy(openResult) });
  const savePlan = el('button', { type: 'button', className: 'btn', textContent: t('lp.saveResult'), onclick: busy(saveResult) });
  const exportLink = (name) => el('a', { className: 'btn small ghost sc-export', href: `/api/loadtest/${s.id}/${name}.csv`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name: `${name}.csv` }), download: '' });
  const div = (className) => el('div', { className });

  /* The answer first: passed or not, against which limits, why, and what to do */
  const hero = resultHero({
    chips: [
      ['globe', s.origin],
      ['users', t('lt.res.users', { n: s.config.users })],
      [s.config.loops ? 'repeat' : 'clock', lengthText(s.config)],
      ['history', timeLabel(s.createdAt)],
    ],
    actions: [cancel, report, savePlan, useAgain, again],
  });
  const verdict = div('lt-verdict-box');
  const hints = div('lt-hints');
  const inPlan = el('p', { className: 'lp-tag' });
  hero.box.append(inPlan, verdict, hints);
  const tiles = div('rs-tiles');

  /* The details, one tab each */
  const tabs = el('div', { className: 'sa-tabs lt-tabs', role: 'tablist' });
  const spread = div('lt-spread-box');
  const charts = div('lt-charts');
  const graph = div('lt-graph-box');
  const metrics = el('div', { className: 'sc-actions lt-metrics' });
  const table = div('pf-table-wrap');
  const errors = div('pf-table-wrap');
  const samples = div('lt-log');
  const allCols = el('button', {
    type: 'button',
    className: 'btn small ghost',
    onclick: () => {
      ui.allCols = !ui.allCols;
      drawResults();
    },
  });
  const panelCard = (key, heading, lead, actions, content) =>
    el('section', { className: 'sc-card rs-panel', role: 'tabpanel', ariaLabel: t(`lt.tab.${key}`) }, [
      el('div', { className: 'rs-panel-head' }, [el('div', {}, [el('h3', { textContent: heading }), el('p', { className: 'sc-note', textContent: lead })]), ...actions]),
      ...content,
    ]);
  const panels = {
    chart: panelCard('chart', t('lt.spread'), t('lt.spreadLead'), [exportLink('timeline')], [spread, charts]),
    requests: panelCard('requests', t('lt.aggregate'), s.endpoints.length > 1 ? `${t('lt.aggregateLead')} ${t('lt.sortHint')}` : t('lt.aggregateLead'), [allCols, exportLink('aggregate')], [metrics, graph, table]),
    errors: panelCard('errors', t('lt.errors'), t('lt.errorsLead'), [exportLink('errors')], [errors]),
    samples: panelCard('samples', t('lt.samples'), t('lt.samplesLead'), [exportLink('requests')], [samples]),
  };

  const results = historyCard();
  const fillSaved = () => {
    const plan = planOf(s) || s.saved;
    inPlan.hidden = !plan;
    if (plan) inPlan.replaceChildren(...iconText('folder', planTitle(plan)));
    savePlan.hidden = !!planOf(s) || !plans;
    results.fill();
  };
  fillSaved();
  view = { id: s.id, lang: getLang(), hero, cancel, again, useAgain, report, hints, verdict, tiles, tabs, panels, spread, charts, graph, metrics, table, allCols, errors, samples, fillSaved, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      ctx.header(t('lt.lead')),
      hero.box,
      tiles,
      tabs,
      ...Object.values(panels),
      results.box,
    ]),
  );
  // The charts are drawn for the width they get, so their text is never stretched.
  const v = view;
  const resized = new ResizeObserver(() => {
    if (view !== v || current?.id !== v.id) return;
    fillCharts(v, current);
    fillGraph(v, current);
  });
  resized.observe(charts);
  resized.observe(graph);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.hero.box)) buildResults(s);
  const v = view;
  const running = s.status === 'running';
  const broke = s.status === 'stopped' || s.status === 'error';

  const verdict = s.verdict && (s.total.requests || !running) ? s.verdict : null;
  const why = verdict ? explainVerdict(s) : null;
  const part = !s.loops ? s.elapsedSec / s.config.durationSec : running ? s.loops.done / s.loops.total : 1;
  v.hero.set({
    level: verdict ? (verdict.pass ? 'pass' : 'fail') : broke ? 'fail' : 'none',
    ico: 'load',
    sofar: !verdict?.final,
    word: verdict ? t(verdict.pass ? 'lt.verdict.pass' : 'lt.verdict.fail') : '',
    note: !verdict ? '' : !verdict.final ? t('lt.verdict.sofar') : !verdict.complete ? t('lt.verdict.partial') : '',
    title: why ? t(`lt.why.title.${why.title}`) : running ? t('lt.res.first') : statusText(s),
    // "Done" says nothing next to the verdict; why a test ended early does.
    status: running || (why && s.status !== 'done') ? statusText(s) : '',
    broke,
    progress: running ? part : null,
  });
  v.cancel.hidden = !running;
  v.again.hidden = running;
  v.useAgain.hidden = running;
  v.report.hidden = running || !s.total.requests;

  const quit = s.gaveUp?.users || [];
  const notes = s.hints.map((h) => t(`lt.hint.${h}`));
  if (s.loops?.timeUp) notes.unshift(t('lt.timeUp', { done: s.loops.done, total: s.loops.total, min: s.config.durationSec / 60 }));
  if (quit.length) notes.unshift(t('lt.gaveUp', { n: quit.length, total: s.config.users, tries: s.gaveUp.tries, list: quit.slice(0, 10).join(', ') + (quit.length > 10 ? ', …' : '') }));
  v.hints.replaceChildren(...notes.map((text) => el('p', { className: 'sc-note over', textContent: text })));
  v.verdict.replaceChildren(...(verdict ? verdictView(s, verdict, why) : []));

  v.tiles.replaceChildren(...tiles(s));
  fillTabs(v, s);
  for (const key of TABS) v.panels[key].hidden = ui.tab !== key;

  v.spread.replaceChildren(...[spreadView(s)].filter(Boolean));
  fillCharts(v, s);
  v.allCols.textContent = t(ui.allCols ? 'lt.cols.less' : 'lt.cols.all');
  fillGraph(v, s);
  fillTable(v, s);
  const answered = s.total.requests > 0;
  v.errors.replaceChildren(s.errors?.length ? errorsTable(s, s.log && ((step) => showLog({ step: String(step), result: 'fail' }))) : answered ? emptyNote('check', t('lt.res.noErrors')) : emptyNote('clock', t('lt.res.nothing')));
  fillLog(v, s);
}

/** Everything but the list of requests (it holds what was sent and answered), for saveReport(). */
function loadReport(s) {
  const requests = [graphView(s, 1080, ui.metric), aggregateTable(s, { all: true })];
  return {
    kind: 'load-test',
    title: t('lt.reportTitle'),
    url: s.origin,
    time: timeLabel(s.createdAt),
    top: [view.hero.box, view.tiles],
    parts: [
      reportPart('requests', t('lt.aggregate'), t('lt.aggregateLead'), requests),
      reportPart('chart', t('lt.spread'), t('lt.spreadLead'), [spreadView(s), el('div', { className: 'lt-charts' }, charts(s, 540))]),
      reportPart('errors', t('lt.errors'), t('lt.errorsLead'), s.errors?.length ? errorsTable(s) : emptyNote('check', t('lt.res.noErrors'))),
    ],
  };
}

/** Under "passed or not": each limit as a meter, then what happened and what to do about it. */
function verdictView(s, v, why) {
  const measured = (c) => (c.id === 'p95' || c.id === 'errors') && typeof c.value === 'number';
  const check = (c) =>
    el('li', { className: c.pass ? 'pass' : 'fail' }, [
      el('span', { className: 'lt-mark', textContent: c.pass ? '✓' : '✕', ariaHidden: 'true' }),
      el('span', { textContent: c.id === 'stopped' ? t('lt.check.stopped') : c.id === 'p95' ? t('lt.check.noP95') : t('lt.check.apdex', { value: apdexText(c.value), limit: apdexText(c.limit) }) }),
    ]);
  const words = {
    over: ({ list, more }) => ({ list: list.map((e) => `${e.name} (${ms(e.p95)})`).join(', '), more }),
    always: ({ name, min }) => ({ name, min: ms(min) }),
    topError: ({ step, key, n, errors }) => ({ what: failText(s.config, step, key), where: stepTitle(s.config, step), n: int(n), errors: int(errors) }),
  };
  const lines = (ico, title, items) =>
    items.length ? el('div', { className: 'lt-why' }, [el('h4', {}, iconText(ico, t(title))), el('ul', {}, items.map((x) => el('li', { textContent: t(`lt.why.${x.id}`, words[x.id]?.(x) ?? x) })))]) : null;
  const meters = v.checks.filter(measured);
  // Without a single answer there is no share of failed requests either: "no answer to measure" says it.
  const others = v.checks.filter((c) => !measured(c) && c.id !== 'errors');
  const reasons = [lines('alert', 'lt.why.facts', why.facts), lines('bulb', 'lt.why.advice', why.advice)].filter(Boolean);
  return [
    meters.length ? el('div', { className: 'lt-meters' }, meters.map(meter)) : null,
    others.length ? el('ul', { className: 'lt-checks' }, others.map(check)) : null,
    reasons.length ? el('div', { className: 'lt-reasons' }, reasons) : null,
  ].filter(Boolean);
}

/** One pass criterion: the measured value against its limit (the mark on the bar). */
function meter({ id, value, limit, pass }) {
  const fmt = id === 'p95' ? ms : (x) => `${dec(x, 2)} %`;
  const top = Math.max(limit / 0.75, value * 1.02) || 1;
  const over = limit > 0 && value >= 1.1 * limit ? t('lt.meter.times', { n: dec(value / limit, 1) }) : t('lt.meter.over');
  return el('div', { className: `lt-meter ${pass ? 'pass' : 'fail'}` }, [
    el('div', { className: 'lt-meter-head' }, [...iconText(id === 'p95' ? 'clock' : 'alert', t(`lt.meter.${id}`)), el('small', { className: `bchk-chip ${pass ? 'pass' : 'fail'}`, textContent: pass ? t('lt.meter.ok') : over })]),
    el('p', { className: 'lt-meter-value' }, [el('strong', { textContent: fmt(value) }), el('span', { textContent: t('lt.meter.limit', { limit: fmt(limit) }) })]),
    barTrack(value / top, limit / top),
    el('small', { textContent: t(`lt.meter.${id}Note`) }),
  ]);
}

/** The usual names for an APDEX score. */
const apdexLevel = (v) => (v >= 0.94 ? 'excellent' : v >= 0.85 ? 'good' : v >= 0.7 ? 'fair' : v >= 0.5 ? 'poor' : 'bad');

function tiles(s) {
  const tot = s.total;
  const rated = tot.requests > 0 && typeof tot.apdex === 'number' ? apdexLevel(tot.apdex) : '';
  const tile = (ico, value, key, note, level, title) => resultTile({ ico, value, label: t(`lt.stat.${key}`), note, level, title });
  return [
    tile('traffic', int(tot.requests), 'requests', t('lt.stat.requestsNote', { ok: int(tot.requests - tot.errors), bad: int(tot.errors) })),
    tile('bolt', tot.rps === null ? '–' : dec(tot.rps), 'rps', t('lt.stat.rpsNote')),
    tile('clock', ms(tot.p50), 'p50', t('lt.stat.p50Note')),
    tile('gauge', ms(tot.p99), 'p99', t('lt.stat.p99Note')),
    tile(['poor', 'bad'].includes(rated) ? 'frown' : 'smile', rated ? apdexText(tot.apdex) : '–', 'apdex', [rated && t(`lt.apdex.${rated}`), `T = ${ms(s.config.apdex?.t ?? 500)}`].filter(Boolean).join(' · '), { excellent: 'pass', good: 'pass', fair: 'warn', poor: 'fail', bad: 'fail' }[rated], t('lt.stat.apdexTitle')),
  ];
}

/* The tabs: what each one answers, with its outcome */

function fillTabs(v, s) {
  const p95Limit = s.config.criteria?.p95Ms;
  const slow = p95Limit == null ? 0 : s.endpoints.filter((e) => e.p95 > p95Limit).length;
  const failing = s.endpoints.filter((e) => e.errors).length;
  const { requests, errors } = s.total;
  const tooMany = s.verdict?.checks.some((c) => c.id === 'errors' && !c.pass);
  const wait = t('lt.res.nothing');
  const info = {
    chart: { ico: 'load', status: requests ? t('lt.tab.chartStatus', { p95: ms(s.total.p95) }) : wait },
    requests: {
      n: s.endpoints.length,
      level: !requests ? '' : slow ? 'poor' : failing ? 'fair' : 'good',
      status: !requests ? wait : slow || failing ? t('lt.tab.requestsBad', { slow, failing }) : t('lt.tab.requestsFine'),
    },
    errors: {
      n: errors,
      level: !requests ? '' : !errors ? 'good' : tooMany ? 'poor' : 'fair',
      status: !requests ? wait : errors ? t('lt.tab.errorsBad', { pct: pct(s.total.errorRate) }) : t('lt.tab.errorsFine'),
    },
    samples: { n: s.log?.lines || 0, status: s.log?.lines ? t('lt.tab.samplesStatus', { n: int(s.log.responses) }) : wait },
  };
  const sig = JSON.stringify([ui.tab, info]);
  if (v.sig.tabs === sig) return;
  v.sig.tabs = sig;
  const focused = v.tabs.contains(document.activeElement);
  v.tabs.replaceChildren(
    ...TABS.map((key) => {
      const { ico, n, level = '', status } = info[key];
      return el('button', { type: 'button', role: 'tab', className: 'sa-tab', ariaSelected: String(ui.tab === key), onclick: () => ((ui.tab = key), drawResults()) }, [
        el('span', { className: `sa-count ${level}${n > 999 ? ' long' : ''}` }, ico ? icon(ico) : el('strong', { textContent: int(n) })),
        el('span', { className: 'sa-tab-text' }, [el('strong', { textContent: t(`lt.tab.${key}`) }), el('span', { className: 'sa-ask', textContent: t(`lt.ask.${key}`) }), el('small', { textContent: status })]),
      ]);
    }),
  );
  if (focused) v.tabs.querySelector('[aria-selected="true"]')?.focus();
}

/* ---------- Charts: how the response times spread; per second: p95 in ms, and requests ---------- */

/** From the fastest to the slowest answer, as bars on one scale; also there when the test was short. */
function spreadView(s) {
  const tot = s.total;
  if (typeof tot.p50 !== 'number') return null;
  const limit = s.config.criteria?.p95Ms ?? null;
  const rows = [
    ['min', tot.minMs],
    ['p50', tot.p50],
    ['p90', tot.p90],
    ['p95', tot.p95],
    ['p99', tot.p99],
    ['max', tot.maxMs],
  ].filter(([, x]) => typeof x === 'number');
  const top = Math.max(limit ?? 0, ...rows.map(([, x]) => x)) * 1.02 || 1;
  const row = ([key, value]) => {
    const judged = key === 'p95' && limit !== null;
    return el('li', { className: judged ? `judged ${value > limit ? 'fail' : 'pass'}` : '' }, [el('span', { textContent: t(`lt.spread.${key}`) }), barTrack(value / top, limit === null ? null : limit / top), el('b', { textContent: ms(value) })]);
  };
  return el('div', { className: 'lt-spread' }, [el('ul', {}, rows.map(row)), limit === null ? null : el('p', { className: 'lt-spread-key' }, [el('i'), el('span', { textContent: t('lt.spread.limit', { limit: ms(limit) }) })])]);
}

const CHART_GAP = 16;
const H = 180;
const PAD = { l: 52, r: 18, t: 10, b: 24 };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A round top for the y axis: by default 1, 2, 2.5 or 5 × a power of ten. */
function niceMax(v, steps = [1, 2, 2.5, 5, 10]) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return steps.map((m) => m * p).find((m) => m >= v);
}

function fillCharts(v, s) {
  const room = Math.floor(v.charts.clientWidth);
  if (!room) return; // another tab or module is open: drawn once this one is
  const cols = room >= 2 * 320 + CHART_GAP ? 2 : 1;
  const width = Math.floor((room - (cols - 1) * CHART_GAP) / cols);
  const sig = `${s.timeline.length}|${s.status}|${width}`;
  if (v.sig.charts === sig) return;
  v.sig.charts = sig;
  v.charts.replaceChildren(...charts(s, width));
}

function charts(s, width) {
  const tl = s.timeline;
  if (tl.length < 3 && s.status !== 'running') return [emptyNote('load', t('lt.chart.short'))];
  if (!tl.length) return [emptyNote('clock', t('lt.chart.empty'))];
  return [
    lineChart(s, width, { title: t('lt.chart.p95'), series: [{ key: 'p95', label: 'p95', cls: 'lt-s-main' }], fmt: ms, limit: s.config.criteria?.p95Ms }),
    lineChart(s, width, { title: t('lt.chart.rps'), series: [{ key: 'requests', label: t('lt.chart.ok'), cls: 'lt-s-main' }, { key: 'errors', label: t('lt.chart.err'), cls: 'lt-s-err' }], fmt: (v) => v.toLocaleString(lang(), { maximumFractionDigits: 1 }) }),
  ];
}

function lineChart(s, W, { title, series, fmt, limit = null }) {
  const tl = s.timeline;
  const total = Math.max(s.loops ? 2 : s.config.durationSec, tl.length); // with loops: as long as it takes
  const max = niceMax(Math.max(limit ?? 0, ...series.flatMap((sr) => tl.map((p) => p[sr.key] ?? 0))));
  const x = (sec) => PAD.l + ((sec - 1) / Math.max(1, total - 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const grid = [0, 0.5, 1].map((f) => `<line class="lt-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(max * f)}" y2="${y(max * f)}"/><text class="lt-axis" x="${PAD.l - 6}" y="${y(max * f) + 4}" text-anchor="end">${esc(fmt(max * f))}</text>`).join('');
  const ticks = [...new Set([1, Math.round(total / 2), total])].map((sec) => `<text class="lt-axis" x="${x(sec)}" y="${H - 6}" text-anchor="middle">${esc(durationText(sec))}</text>`).join('');
  const lines = series
    .map((sr) => {
      const pts = tl.filter((p) => typeof p[sr.key] === 'number').map((p) => [x(p.t).toFixed(1), y(p[sr.key]).toFixed(1)]);
      if (!pts.length) return '';
      const path = pts.map((p) => p.join(',')).join(' ');
      const area = sr.cls === 'lt-s-main' ? `<polygon class="lt-area" points="${pts[0][0]},${y(0)} ${path} ${pts[pts.length - 1][0]},${y(0)}"/>` : '';
      return `${area}<polyline class="lt-line ${sr.cls}" points="${path}"/>`;
    })
    .join('');
  // The pass criterion: what stays under this line passes.
  const limitLine = limit == null ? '' : `<line class="lt-limit" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(limit)}" y2="${y(limit)}"/><text class="lt-axis lt-limit-text" x="${W - PAD.r}" y="${y(limit) + (y(limit) < PAD.t + 12 ? 13 : -5)}" text-anchor="end">${esc(t('lt.chart.limit', { limit: fmt(limit) }))}</text>`;
  const legend = series.length > 1 ? el('div', { className: 'lt-legend' }, series.map((sr) => el('span', { className: sr.cls }, [el('i'), sr.label]))) : null;
  const wrap = el('figure', { className: 'lt-chart' }, [el('figcaption', {}, [title, legend])]);
  const plot = el('div', { className: 'lt-plot' });
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${grid}${ticks}${limitLine}${lines}<line class="lt-cross" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/></svg>`;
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

/* ---------- Per step (JMeter's Aggregate Report), errors, every request ---------- */

function codesText(codes) {
  return Object.entries(codes || {})
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${/^\d+$/.test(k) ? k : t(`lt.err.${k}`) === `lt.err.${k}` ? k : t(`lt.err.${k}`)} × ${int(n)}`)
    .join(' · ');
}

/** A table cell with a bar before its number, to compare the rows at a glance. */
const barCell = (text, part, limit = null, cls = '') => el('td', { className: `lt-bar-cell ${cls}` }, el('div', {}, [barTrack(part, limit), el('b', { textContent: text })]));

const two = (v) => (typeof v === 'number' ? v.toLocaleString(lang(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–');

/** Throughput as JMeter writes it: per second, or per minute or hour when that is less than one. */
function throughputText(perSec) {
  if (typeof perSec !== 'number') return '–';
  const [v, unit] = perSec >= 1 ? [perSec, 'sec'] : perSec * 60 >= 1 ? [perSec * 60, 'min'] : [perSec * 3600, 'hour'];
  return `${dec(v)}/${unit}`;
}

/* The columns of JMeter's Aggregate Report, in its order and with its names in every language, so the two
 * can be laid side by side: [key in the summary, heading, text, only under "all columns"]. */
const COLS = [
  ['requests', '# Samples', int],
  ['meanMs', 'Average', int],
  ['p50', 'Median', int],
  ['p90', '90% Line', int],
  ['p95', '95% Line', int],
  ['p99', '99% Line', int],
  ['minMs', 'Min', int],
  ['maxMs', 'Maximum', int],
  ['errorRate', 'Error %', (v) => `${two(100 * v)}%`],
  ['rps', 'Throughput', throughputText],
  ['kbps', 'Received KB/s', two],
  ['sentKbps', 'Sent KB/s', two],
  ['stdMs', 'Std. Dev.', int, true],
  ['apdex', 'APDEX', apdexText, true],
];
const METRICS = COLS.filter(([key]) => /Ms$|^p\d/.test(key) && key !== 'stdMs');
const headingOf = (key) => COLS.find(([k]) => k === key)[1];
/** A request that has not been sent (yet) has no error rate or throughput either. */
const cellText = (e, [key, , text]) => (e.requests || key === 'requests' ? text(e[key]) : '–');

function aggregateTable(s, { all = ui.allCols, sortable = false } = {}) {
  const limit = s.config.criteria?.p95Ms ?? null;
  const cols = COLS.filter(([, , , more]) => all || !more);
  const heading = ([key, text], cls = 'num') => {
    if (!sortable) return el('th', { className: cls, textContent: text });
    const on = ui.sort?.key === key;
    // The slowest first, then the fastest, then the order of the test again.
    const next = !on ? { key, up: key === 'name' } : ui.sort.up === (key === 'name') ? { key, up: key !== 'name' } : null;
    const b = el('button', { type: 'button', className: 'lt-sort', title: t('lt.sort'), textContent: `${text}${on ? (ui.sort.up ? ' ↑' : ' ↓') : ''}`, onclick: () => ((ui.sort = next), drawResults()) });
    b.dataset.key = key;
    return el('th', { className: cls, ariaSort: on ? (ui.sort.up ? 'ascending' : 'descending') : 'none' }, b);
  };
  const row = (label, sub, e, { cls = '', title = '', judge = true } = {}) =>
    el('tr', { className: cls, title }, [
      el('td', { className: 'lt-req' }, [label, sub ? el('small', { textContent: sub }) : null]),
      ...cols.map((c) => {
        const bad = c[0] === 'errorRate' ? e.errors > 0 : judge && c[0] === 'p95' && limit !== null && e.p95 > limit;
        return el('td', { className: `num${bad ? ' lt-err' : ''}`, textContent: cellText(e, c) });
      }),
      all ? el('td', { className: 'lt-codes', textContent: codesText(e.codes) }) : null,
    ]);
  const rows = [...s.endpoints];
  if (sortable && ui.sort) {
    const { key, up } = ui.sort;
    const none = (e) => typeof e[key] !== 'number' || !e.requests;
    rows.sort((x, y) => (key === 'name' ? x.name.localeCompare(y.name) * (up ? 1 : -1) : none(x) || none(y) ? none(x) - none(y) : (x[key] - y[key]) * (up ? 1 : -1)));
  }
  const body = rows.map((e) =>
    row(el('span', {}, [el('span', { className: 'lt-method', textContent: e.method }), ` ${shortName(e)}`, e.once ? el('span', { className: 'bchk-chip muted lt-once', textContent: t('lt.once') }) : null]), e.name !== `${e.method} ${pathOf(e.url)}` ? pathOf(e.url) : '', e, { title: e.url }),
  );
  // Sums (one loop, total) are not judged: only a request can be too slow.
  if (s.iterations && s.endpoints.length > 1) body.push(row(el('em', { textContent: t('lt.iteration') }), '', s.iterations, { cls: 'lt-iteration', title: t('lt.iterationTitle'), judge: false }));
  if (s.endpoints.length > 1) body.push(row(el('strong', { textContent: 'TOTAL' }), '', s.total, { cls: 'lt-total', judge: false }));
  const head = el('tr', {}, [heading(['name', t('lt.col.url')], ''), ...cols.map((c) => heading(c)), all ? el('th', { textContent: t('lt.col.codes') }) : null]);
  return el('table', { className: 'sc-table lt-table lt-aggregate' }, [el('thead', {}, head), el('tbody', {}, body)]);
}

/** The table, drawn again every second while the test runs: a focused heading keeps the focus. */
function fillTable(v, s) {
  const key = v.table.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  v.table.replaceChildren(aggregateTable(s, { sortable: s.endpoints.length > 1 }));
  if (key) v.table.querySelector(`[data-key="${key}"]`)?.focus();
}

const shortName = (e) => (e.name.startsWith(`${e.method} `) ? e.name.slice(e.method.length + 1) : e.name);

/* ---------- One bar per page (JMeter's Aggregate Graph) ---------- */

const GRAPH = { l: 60, r: 10, t: 22, h: 240, names: 92, min: 46 };

function fillGraph(v, s) {
  const several = s.endpoints.length > 1;
  v.graph.hidden = v.metrics.hidden = !several;
  const room = Math.floor(v.graph.clientWidth);
  if (!several || !room) return;
  const sig = `${s.total.requests}|${s.status}|${room}|${ui.metric}`;
  if (v.sig.graph === sig) return;
  v.sig.graph = sig;
  v.graph.replaceChildren(graphView(s, room, ui.metric));
  if (v.sig.metric === ui.metric) return;
  v.sig.metric = ui.metric;
  const kept = v.metrics.contains(document.activeElement);
  v.metrics.replaceChildren(
    el('div', { className: 'sc-modes', role: 'group', ariaLabel: t('lt.graph.metric') }, METRICS.map(([key, text]) => el('button', { type: 'button', textContent: text, ariaPressed: String(key === ui.metric), onclick: () => ((ui.metric = key), drawResults()) }))),
  );
  if (kept) v.metrics.querySelector('[aria-pressed="true"]')?.focus();
}

function graphView(s, room, metric) {
  const list = s.endpoints;
  const limit = metric === 'p95' ? (s.config.criteria?.p95Ms ?? null) : null; // the limit is about p95 only
  const G = GRAPH;
  const W = Math.max(room, G.l + G.r + list.length * G.min);
  const H = G.t + G.h + G.names;
  const step = (W - G.l - G.r) / list.length;
  const max = niceMax(Math.max(4, limit ?? 0, ...list.map((e) => e[metric] ?? 0)), [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]);
  const y = (v) => G.t + (1 - v / max) * G.h;
  const mid = (i) => G.l + (i + 0.5) * step;
  const wide = Math.min(56, step * 0.68);
  const grid = [0, 0.25, 0.5, 0.75, 1].map((p) => `<line class="lt-grid" x1="${G.l}" x2="${W - G.r}" y1="${y(max * p)}" y2="${y(max * p)}"/><text class="lt-axis" x="${G.l - 8}" y="${y(max * p) + 4}" text-anchor="end">${esc(int(max * p))}</text>`).join('');
  const bars = list
    .map((e, i) => {
      const v = e[metric];
      const name = shortName(e);
      const label = `<text class="lt-axis lt-bar-name" transform="translate(${mid(i) + 4} ${y(0) + 14}) rotate(-40)" text-anchor="end">${esc(name.length > 18 ? `${name.slice(0, 17)}…` : name)}</text>`;
      if (typeof v !== 'number') return `<text class="lt-axis" x="${mid(i)}" y="${y(0) - 6}" text-anchor="middle">–</text>${label}`;
      const top = Math.min(y(v), y(0) - 2);
      const r = Math.min(4, y(0) - top);
      const x0 = mid(i) - wide / 2;
      return `<path class="lt-bar${limit !== null && v > limit ? ' over' : ''}" d="M${x0} ${y(0)}V${top + r}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z"/><text class="lt-axis lt-bar-value" x="${mid(i)}" y="${top - 6}" text-anchor="middle">${esc(int(v))}</text>${label}`;
    })
    .join('');
  const line = limit === null ? '' : `<line class="lt-limit" x1="${G.l}" x2="${W - G.r}" y1="${y(limit)}" y2="${y(limit)}"/>`;
  const title = t('lt.graph', { metric: headingOf(metric) });
  const plot = el('div', { className: 'lt-graph-plot' });
  plot.style.width = `${W}px`;
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">${grid}${line}${bars}</svg>`;
  const tip = el('div', { className: 'lt-tip', hidden: true });
  plot.append(tip);
  plot.addEventListener('pointermove', (ev) => {
    const box = plot.getBoundingClientRect();
    const i = Math.floor((ev.clientX - box.left - G.l) / step);
    const e = list[i];
    tip.hidden = !e;
    if (!e) return;
    tip.textContent = [shortName(e), ...[COLS[0], ...METRICS].map((c) => `${c[1]}: ${cellText(e, c)}`)].join('\n');
    const right = mid(i) + wide / 2 + 8;
    tip.style.left = `${right + tip.offsetWidth < W ? right : mid(i) - wide / 2 - 8 - tip.offsetWidth}px`;
  });
  plot.addEventListener('pointerleave', () => (tip.hidden = true));
  return el('figure', { className: 'lt-chart lt-graph' }, [el('figcaption', {}, [title, limit === null ? null : el('span', { className: 'lt-graph-limit' }, [el('i'), t('lt.chart.limit', { limit: ms(limit) })])]), el('div', { className: 'lt-graph-scroll' }, plot)]);
}

function errorsTable(s, open = null) {
  const head = el('tr', {}, [
    el('th', { textContent: t('lt.errCol.type') }),
    el('th', { textContent: t('lt.errCol.step') }),
    el('th', { className: 'num', textContent: t('lt.errCol.count') }),
    el('th', { textContent: t('lt.errCol.ofErrors') }),
    el('th', { className: 'num', textContent: t('lt.errCol.ofAll') }),
    open ? el('th') : null,
  ]);
  const rows = s.errors.map((e) =>
    el('tr', {}, [
      el('td', { className: 'lt-err', textContent: failText(s.config, e.step, e.key) }),
      el('td', { textContent: stepTitle(s.config, e.step) }),
      el('td', { className: 'num', textContent: int(e.count) }),
      barCell(pct(e.ofErrors), e.ofErrors, null, 'fail'),
      el('td', { className: 'num', textContent: pct(e.ofAll) }),
      open ? el('td', { className: 'num' }, el('button', { type: 'button', className: 'btn small ghost', textContent: t('lt.log.show'), onclick: () => open(e.step) })) : null,
    ]),
  );
  return el('table', { className: 'sc-table lt-table' }, [el('thead', {}, head), el('tbody', {}, rows)]);
}

/* ---------- Every request, with its response (JMeter's View Results Tree) ---------- */

const LOG_PAGE = 100;

/** Open the list on these requests only, such as the failed ones of one step. */
function showLog(only) {
  Object.assign(ui, { tab: 'samples', log: { step: '', result: '', user: '', from: 0, ...only } });
  drawResults();
  view.panels.samples.scrollIntoView({ block: 'nearest' });
}

/** The list is asked for apart from the results, a page at a time: when it is on the screen and there is something new. */
function fillLog(v, s) {
  if (!s.log) return v.samples.replaceChildren(emptyNote('alert', t('lt.log.old')));
  if (!s.log.lines) return v.samples.replaceChildren(emptyNote('clock', t('lt.res.nothing')));
  if (ui.tab !== 'samples') return;
  if (!v.log || !v.samples.contains(v.log.table)) buildLog(v, s);
  const { lines, responses } = s.log;
  const full = lines === s.total.requests && responses === lines;
  v.log.note.hidden = full;
  v.log.note.textContent = full ? '' : s.log.few ? t('lt.log.few') : t('lt.log.room', { all: int(s.total.requests), lines: int(lines), responses: int(responses) });
  const sig = JSON.stringify([ui.log, lines, s.status]);
  if (v.sig.log === sig || v.log.busy) return;
  v.sig.log = sig;
  v.log.busy = true;
  api(`/loadtest/${s.id}/requests?${new URLSearchParams({ ...ui.log, limit: LOG_PAGE })}`)
    .then((found) => view === v && drawLog(v, s, found))
    .catch((err) => {
      if (view === v) v.log.table.replaceChildren(emptyNote('alert', err.message));
    })
    .finally(() => {
      v.log.busy = false;
      if (view === v && current?.id === s.id) fillLog(v, current); // another choice, or more requests since
    });
}

function buildLog(v, s) {
  const choose = (change) => {
    Object.assign(ui.log, { from: 0 }, change);
    marks();
    fillLog(v, current);
  };
  const select = (key, all, options) =>
    el('select', { ariaLabel: all, onchange: (e) => choose({ [key]: e.target.value }) }, [['', all], ...options].map(([value, textContent]) => el('option', { value, textContent, selected: value === ui.log[key] })));
  const results = ['', 'ok', 'fail'].map((r) => el('button', { type: 'button', textContent: t(`lt.log.${r || 'all'}`), onclick: () => choose({ result: r }) }));
  const marks = () => results.forEach((b, i) => (b.ariaPressed = String(['', 'ok', 'fail'][i] === ui.log.result)));
  marks();
  const page = (by) => () => {
    ui.log.from = Math.max(0, ui.log.from + by * LOG_PAGE);
    fillLog(v, current);
  };
  const prev = el('button', { type: 'button', className: 'btn small ghost', textContent: `← ${t('lt.log.prev')}`, onclick: page(-1) });
  const next = el('button', { type: 'button', className: 'btn small ghost', textContent: `${t('lt.log.next')} →`, onclick: page(1) });
  const place = el('span', { className: 'sc-note' });
  v.log = { note: el('p', { className: 'sc-note' }), table: el('div', { className: 'pf-table-wrap' }), prev, next, place, pager: el('div', { className: 'lt-log-pager' }, [prev, place, next]), busy: false };
  v.sig.log = null;
  v.samples.replaceChildren(
    el('div', { className: 'lt-log-bar' }, [
      el('div', { className: 'sc-modes', role: 'group', ariaLabel: t('lt.log.result') }, results),
      s.endpoints.length > 1 ? select('step', t('lt.log.allSteps'), s.endpoints.map((e) => [String(e.i), stepTitle(s.config, e.i)])) : null,
      s.config.users > 1 ? select('user', t('lt.log.allUsers'), Array.from({ length: s.config.users }, (_, i) => [String(i + 1), t('lt.log.user', { n: i + 1 })])) : null,
    ]),
    v.log.note,
    v.log.table,
    v.log.pager,
  );
}

function drawLog(v, s, { total, rows }) {
  const L = v.log;
  const from = ui.log.from;
  L.pager.hidden = total <= LOG_PAGE;
  L.place.textContent = t('lt.log.page', { from: int(from + 1), to: int(from + rows.length), total: int(total) });
  L.prev.disabled = from === 0;
  L.next.disabled = from + rows.length >= total;
  if (!rows.length) return L.table.replaceChildren(emptyNote('clock', t('lt.log.none')));
  // While the test runs the first page soon stays the same: leave it, and the place of the reader in it.
  const sig = JSON.stringify([ui.log, rows]);
  if (L.shown === sig && L.table.querySelector('table')) return;
  L.shown = sig;
  const scenario = s.mode === 'scenario';
  const num = (text) => el('td', { className: 'num', textContent: text });
  const head = ['#', t('lt.log.col.t'), t('lt.log.col.user'), scenario ? t('lt.log.col.loop') : null, [t('lt.log.col.step')], [t('lt.log.col.status')], t('lt.log.col.ms'), t('lt.log.col.bytes'), t('lt.log.col.response')];
  const opened = rows.filter((x) => x.kept);
  const body = rows.map((x) => {
    const open = x.kept ? () => openRequest(s, opened, opened.indexOf(x)) : null;
    return el('tr', { className: open ? '' : 'lt-log-off', onclick: open }, [
      num(int(x.n + 1)),
      num(dec(x.t)),
      num(int(x.user)),
      scenario ? num(int(x.iteration)) : null,
      el('td', { className: 'lt-req' }, [stepTitle(s.config, x.step), x.fail && x.fail !== String(x.status) ? el('small', { className: 'lt-err', textContent: failText(s.config, x.step, x.fail) }) : null]),
      el('td', { className: 'lt-log-status' }, [okChip(x), x.ok && x.status ? ` ${x.status}` : '']),
      num(ms(x.ms)),
      num(x.bytes ? bytesText(x.bytes) : '–'),
      el('td', { className: 'num' }, open ? el('button', { type: 'button', className: 'btn small ghost lt-log-open', textContent: t('lt.log.open') }) : el('small', { className: 'sc-note', textContent: t('lt.log.notKept'), title: s.log.few ? '' : t('lt.log.notKeptTitle') })),
    ]);
  });
  L.table.replaceChildren(
    el('table', { className: 'sc-table lt-table lt-log-table' }, [el('thead', {}, el('tr', {}, head.filter(Boolean).map((h) => (Array.isArray(h) ? el('th', { textContent: h[0] }) : el('th', { className: 'num', textContent: h }))))), el('tbody', {}, body)]),
  );
}

/** One request in a dialog, with the ones before and after it in the list a click away. */
function openRequest(s, list, i) {
  const m = sampleModal(s.config);
  const at = el('span', { className: 'sc-note' });
  const prev = el('button', { type: 'button', className: 'btn small ghost', textContent: `← ${t('lt.log.prev')}`, onclick: () => go(i - 1) });
  const next = el('button', { type: 'button', className: 'btn small ghost', textContent: `${t('lt.log.next')} →`, onclick: () => go(i + 1) });
  if (list.length > 1) m.dialog.append(el('div', { className: 'lt-log-pager lt-log-nav' }, [prev, at, next]));
  const go = async (to) => {
    i = to;
    prev.disabled = i === 0;
    next.disabled = i === list.length - 1;
    at.textContent = t('lt.log.at', { i: int(i + 1), total: int(list.length) });
    try {
      const sample = await api(`/loadtest/${s.id}/sample/${list[to].n}`);
      if (i === to) m.show(sample);
    } catch (err) {
      if (i === to) m.body.replaceChildren(emptyNote('alert', err.message));
    }
  };
  go(i);
}
