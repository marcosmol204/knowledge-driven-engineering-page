# Labs: The Engine Behind MongoDB

The code behind **The Engine Behind MongoDB: WiredTiger Internals**, a course by
[Knowledge Driven Engineering](https://www.youtube.com/@KnowledgeDrivenEngineering). Each video has a lab, so you can check what it
says on your own machine.

## Run it

You need Docker and Node.js 20.19 or newer.

```
git clone https://github.com/marcosmol204/knowledge-driven-engineering-page.git
cd knowledge-driven-engineering-page/wiredtiger/labs
npm install
npm run up      # starts MongoDB 8.0 in Docker, on ports 27017 and 27018, for this machine only
npm run 0       # run a lab by its number
npm run down    # stops MongoDB and deletes the labs' data
```

| Run | Video | What you see |
|---|---|---|
| `npm run 0` | Start here | MongoDB confirms a payment and crashes. The data files say `pending`, but the restarted server says `paid` |
| `npm run 1` | Core Concept #1: Connection | About 500 client connections, and an engine that was opened once |
| `npm run 2` | Core Concept #2: Session | About 25 WiredTiger sessions, however many clients connect. Then 100 transactions stay open |
| `npm run 3` | Core Concept #3: Cursor | 100 paused loops keep no WiredTiger cursor open. A slow loop dies with `CursorNotFound`, and one that keeps its own place finishes |
| `npm run 4` | Core Concept #4: B-tree | One order among a million: 4 pages by its ID, more than 2,000 by a field without an index |
| `npm run 5` | Core Concept #5: Update chains | One order read with two answers, and one counter that causes about 40,000 write conflicts |

New labs arrive with their videos.

## 0. The crash

```
  1.1s  checkpoint: the data files say pending
  1.1s  order.save() returned: paid
  2.3s  mongod crashed
  3.5s  a copy opened without its journal says: pending
  5.2s  mongod restarted, findById says: paid
```

The lab asks for a checkpoint just before the payment, so the data files are known to say `pending`. The crash is the server process
being killed, which is not the same as a power cut. If the copy says `paid`, MongoDB's own checkpoint, about once a minute, landed
between the payment and the crash: run it again.

## 1. The connection

```
One instance             client connections:   3   WiredTiger opened: 1
Five more, pools full    client connections: 503   WiredTiger opened: 1
After 500 findById       client connections: 514   WiredTiger opened: 1
Every call returned: order 65f000000000000000000001, paid

A second mongod on the same directory:
DBPathInUse: Unable to lock the lock file: /data/db/mongod.lock ...
```

Your client connections can differ by a few connections. Try next: set `POOL` to 10 in `01-connection.js`. Which number changes, and which
one does not?

## 2. The session

```
One instance                       client connections:   8   WiredTiger sessions:  26
Five more, 500 connections, idle   client connections: 503   WiredTiger sessions:  26
100 startSession()                 client connections: 508   WiredTiger sessions:  26
100 findById, one by one           client connections: 514   WiredTiger sessions:  26
100 transactions, left open        client connections: 519   WiredTiger sessions: 124
All committed                      client connections: 519   WiredTiger sessions: 124

Another change to the same order: gave up after a second, MaxTimeMSExpired
After the commit: went through
```

Your counts can differ by a few. They stay at 124 after the commits because MongoDB keeps the sessions it has opened, to use them again. Try
next: set `TRANSACTIONS` to 10 in `02-session.js`. How many sessions do you expect?

## 3. The cursor

```
Before                     MongoDB cursors:   0   WiredTiger cursors:   8
100 loops, paused          MongoDB cursors: 100   WiredTiger cursors:   8

Slow work, 80 seconds without asking for more orders:
  for await (find)   stopped after 16933 orders, CursorNotFound
  after the last _id finished, 40000 orders

The server restarts in the middle:
  for await (find)   stopped after 16933 orders, MongoNetworkError
  after the last _id finished, 40000 orders
```

It takes about a minute and a half, because it waits for a real timeout. MongoDB forgets a quiet loop after 30 minutes by default; the server
of this lab, which starts and stops with it on port 27019, forgets it after 1. The orders are about 1 KB. Try next: add `.batchSize(1000)` to the first loop's `find`.
How many orders does it read before it dies?

## 4. The B-tree

```
findById(id)                   orders read:       1   pages read from disk:     4    collection 2, _id_ 2
findOne({ trackingCode })      orders read: 500,000   pages read from disk:  2252    collection 2252
the same, with an index        orders read:       1   pages read from disk:     4    collection 2, trackingCode_1 2

One new order, writes per tree: collection 1, _id_ 1, trackingCode_1 1
```

It saves a million small orders, and restarts MongoDB before each search, so that almost nothing is in memory. Each tree is three pages deep;
its first page is loaded when the table is opened, so the search reads two. Try next: set `WANTED` to 10. Which line changes?

## 5. The update chain

```
After the update, you read: paid   the report, still running, reads: pending

20,000 payments, 500 at the same time:
1 counter     payments counted: 20,000   write conflicts: 40,861
100 counters  payments counted: 20,000   write conflicts:  1,098
```

Your conflicts will differ, on every run. The payments counted will not: MongoDB starts a single update over until it gets through. Try next:
set `INSTANCES` to 10 and `AT_ONCE` to 1000 in `05-update-chains.js`. Do more servers help?

## If a port is taken

Change 27017 in `docker-compose.yml` and `order.js`, or 27018 in `docker-compose.yml`, `00-crash.js` and `02-session.js`.

MongoDB and WiredTiger are trademarks of MongoDB, Inc. This project is not affiliated with it.
