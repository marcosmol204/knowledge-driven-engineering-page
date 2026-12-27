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
| `npm run 6` | Core Concept #6: Transactions | Two counts that add up to more than 10,000 orders, and one snapshot that adds up to exactly 10,000. Then a snapshot that runs out: `SnapshotTooOld` |
| `npm run 7` | Core Concept #7: Cache | The same 2,000 writes a second on a slow disk and on a fast one: on the slow one, the dirty pages reach 20% of the cache and a write goes from under 1 ms to more than 100 |
| `npm run 8` | Core Concept #8: Blocks | Half the orders deleted, and the file stays 275 MB with 137 MB free inside it. Compact takes it to 208 MB |
| `npm run 9` | Core Concept #9: Reconciliation | Half the orders deleted: on one server the file stays about the same, on a replica set it grows by half, because the deleted orders are written again |
| `npm run 10` | Core Concept #10: History store | Four jobs over the same 20,000 orders. Ten passes with new content grow `WiredTigerHS.wt` by about 250 MB, one pass by 23 MB. A report still reads `pending` |
| `npm run 11` | Core Concept #11: Checkpoints | The same 130,000 changes on two servers: once a minute, the disk gets about 58 MB. Every five seconds, about 320 MB |
| `npm run 12` | Core Concept #12: Journal | 300 confirmed payments and a server killed at once: with `j: false` none are left, with `j: true` all 300 |
| `npm run gotchas` | WiredTiger in Practice: Gotchas | Random IDs that read about 98,000 index pages instead of none, an index that moves its keys on every update, one transaction too big for the cache, and 200 overdrawn customers with no error |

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

## 6. The transaction

```
10,000 orders, all pending at the start. The shop keeps paying while the report runs.

Two counts, no transaction:  pending 9,970 + paid 4,106 = 14,076
Two counts, one snapshot:    pending 9,957 + paid 43 = 10,000

A snapshot cursor, history window 5 seconds:
First batch read: 100 orders. Then ten seconds of writes.
Next orders read: 0   error: SnapshotTooOld
```

Your numbers will differ on every run. The snapshot's total was exactly 10,000 in every run we did, because both counts see one moment. The lab changes `minSnapshotHistoryWindowInSeconds` to 5 for its second part, and puts it back at the end. Try next: set `WINDOW` to 300, MongoDB's default. We ran it: the cursor does not fail. It reads the other 9,900 orders after ten seconds of writes, with no error. The window is what makes the difference.

## 7. The cache

```
Saving 300,000 orders. Then the sale: 2,000 writes a second, 40 seconds.

A slow disk, 30 MB a second
  seconds   writes a second   half of them took under   dirty, at most   pages written by requests
      0-5             2,000                    0.6 ms              13%                           0
     5-10               642                    0.7 ms              20%                         282
    10-15             1,108                   15.0 ms              20%                         351
    15-20             1,269                  123.4 ms              20%                       1,299
    20-25             1,563                  137.6 ms              20%                       1,568
    25-30             1,587                  134.7 ms              20%                       1,937
    30-35             1,439                  144.2 ms              20%                       1,805
    35-40             1,495                  142.8 ms              20%                       1,872

The same server with a fast disk
  seconds   writes a second   half of them took under   dirty, at most   pages written by requests
      0-5             2,000                    0.6 ms              10%                           0
     5-10             1,998                    0.6 ms              10%                           0
    10-15             2,001                    0.6 ms              11%                           0
    15-20             2,000                    0.6 ms              10%                           0
    20-25             2,000                    0.6 ms              10%                           0
    25-30             2,000                    0.6 ms              11%                           0
    30-35             1,999                    0.6 ms              11%                           0
    35-40             2,001                    0.6 ms              12%                           0
```

The writes and the server are the same in both halves; only the speed of the disk changes. Each write changes a page in memory. On the slow
disk, WiredTiger can't write the changed (dirty) pages as fast as they pile up. When they reach 20% of the cache, the requests have to write
pages too, and the median write goes from less than a millisecond to more than a hundred.

This run takes about two minutes, and it needs about 2 GB of free memory for Docker. The lab starts its own MongoDB on port 27020, with a cache
of half a gigabyte, and removes it at the end. Numbers move a lot between runs: in our three, the slow median went up to between 81 and 602 ms, and once the fast
disk touched 20% too, for about ten seconds. The slow disk is a limit that Docker sets on `/dev/vda`, Docker Desktop's disk. On Linux, give it yours:
`DISK_DEVICE=/dev/nvme0n1 npm run 7`. Try next: set `PER_SECOND` to 500 in `07-cache.js`. Does the slow disk keep up?

## 8. The blocks

```
Saving 250,000 orders of about 1 KB each...

1. saved                         documents: 250,000   file:   275.1 MB   free inside it:     0.0 MB
2. deleted the older half        documents: 125,000   file:   275.1 MB   free inside it:   137.4 MB
3. saved the same number again   documents: 375,000   file:   420.1 MB   free inside it:     5.8 MB
4. deleted half of the rest      documents: 187,500   file:   420.1 MB   free inside it:   212.5 MB
5. compact                       documents: 187,500   file:   207.7 MB   free inside it:     0.1 MB
```

The file is the collection's own (`storageSize` is its size on disk); each index has one too. Every size is read after a checkpoint, so the
numbers are the saved ones. Sizes change a little between runs, and the shape does not. Try next: set `ORDERS` to 50_000 in `08-blocks.js`.
Does the file still stay the same size after the first delete?

## 9. Reconciliation

```
100,000 orders of about 1 KB each. Then we delete the older half.

one server   file before:  109.8 MB   after:  117.3 MB   free inside it:   62.3 MB   written by the delete:    7.4 MB
replica set  file before:  114.4 MB   after:  172.8 MB   free inside it:   57.1 MB   written by the delete:   55.9 MB
```

Both servers get the same orders and the same delete. On a replica set, MongoDB keeps about five minutes of history, so the deleted orders may still be
needed, and WiredTiger writes them again, marked with the time they ended. Every size is read after a checkpoint. In five runs, the replica set's file went from
111 to 114 MB to between 167 and 181 MB. The single server's file stayed the same once, and grew by about 7 MB in the others, probably because a checkpoint ran in the middle of the delete.
Try next: delete in five batches with a pause between them. We did, with two seconds, and the file grew just as much.

## 10. The history store

```
20,000 orders of about 1 KB each. "The archive" is the history store, WiredTigerHS.wt.

10 passes, new content each time           orders:   21.4 MB   archive grew:  252.8 MB   the shop reads "pass 10", the report "pending", from the archive
10 passes, only the status                 orders:   21.4 MB   archive grew:   32.4 MB   the shop reads "pass 10", the report "pending", from the archive
10 passes, whole order, new status only    orders:   21.4 MB   archive grew:   42.9 MB   the shop reads "pass 10", the report "pending", from the archive
1 pass, new content                        orders:   21.4 MB   archive grew:   22.7 MB   the shop reads "pass 1", the report "pending", from the archive
```

The archive is one file for all collections, `WiredTigerHS.wt` in the data folder, and each job shows how much it grew. What counts is how much
really changes, and how many times: sending the whole order with only a new status costs about the same as changing the status alone. In our three runs, the jobs added 250 to
253 MB, 32 to 38 MB, 38 to 43 MB, and about 23 MB. The lab starts its own replica set on port 27021, and removes it at the end. Try next: change the 10 passes of the first job to 3.

## 11. The checkpoint

```
20,000 orders, then 2,000 changes a second for 65 seconds. The same changes on both.

  seconds    syncdelay 60 s (default)               syncdelay 5 s
      0-5                      0.0 MB                     21.2 MB
     5-10                      0.0 MB                     21.2 MB
    10-15                     15.5 MB                     21.2 MB
    15-20                      0.0 MB                     21.2 MB
    20-25                      0.0 MB                     21.2 MB
    25-30                      0.0 MB                     21.2 MB
    30-35                      0.0 MB                     21.2 MB
    35-40                      0.0 MB                     42.4 MB
    40-45                      0.0 MB                     25.3 MB
    45-50                      0.0 MB                     22.1 MB
    50-55                     21.2 MB                     21.2 MB
    55-60                      0.0 MB                     21.2 MB
    60-65                      0.0 MB                     21.2 MB
final save                     21.2 MB                     21.2 MB

    total                     57.8 MB                    322.7 MB
checkpoints, final save included                           2                          15
```

Each row is five seconds of changes. Both servers get the same orders and the same 130,000 changes over 65 seconds, and the last row is the save both servers make at the end, so the count includes it. Three runs: the default server wrote 57.3 to 57.8 MB, and the five-second server wrote 309.6 to 328.9 MB. The default saved once in the minute, and the five-second one 14 or 15 times, counting the final save. The default server's 10 to 15 second row shows about 15 MB in every run. That write is not a save: a check run outside the lab traced it to application threads writing pages during forced eviction, and the lab's byte counter includes it. The lab starts two MongoDB servers on ports 27022 and 27023, and removes them at the end. It takes about 75 seconds. Try next: change `--syncdelay 5` to `--syncdelay 15` in `docker-compose.yml`. Where does the total land?

And what if the server crashes? `npm run 11:crash` kills it five times, in the middle of thousands of changes, a moment after a checkpoint starts:

```
crash 1, after 35,666 changes   orders: 50,000   in the index: 50,000   valid: true
crash 2, after 40,962 changes   orders: 50,000   in the index: 50,000   valid: true
crash 3, after 41,738 changes   orders: 50,000   in the index: 50,000   valid: true
crash 4, after 43,072 changes   orders: 50,000   in the index: 50,000   valid: true
crash 5, after 42,235 changes   orders: 50,000   in the index: 50,000   valid: true
```

The orders and their index are two files, and they agree after every restart. The restart begins from the last complete checkpoint, and then the journal
brings back what came after it. It takes about half a minute.

## 12. The journal

```
300 payments confirmed, then the server is killed at once.

  w: 1, j: false      0 of 300 still there
  w: 1, j: true     300 of 300 still there
```

A write with `j: true` waits until its journal record is on disk. With `j: false`, MongoDB confirms it first, and a crash before the next
journal sync loses it. This lab syncs the journal every 500 ms instead of the default 100, so the kill lands inside that window: at the
default, you lose less, and sometimes nothing. It starts its own server on port 27024, and removes it at the end. Try next: remove the
`--journalCommitInterval` line in `docker-compose.yml` and run it a few times.

## Gotchas

```
1. Keys are kept in order. 1,500,000 orders, then 200,000 more:
  random (UUID v4)   index pages read from disk:   98,697   index written:  1,166 MB   index size:   78 MB   took 4.5 s
  by time (UUID v7)  index pages read from disk:        0   index written:      5 MB   index size:   60 MB   took 0.9 s

2. A key can't be changed in place. 200,000 orders, and 50,000 of them go from pending to paid:
  4 indexes without status   keys deleted:       0   keys added:       0   written to the indexes:    0 MB
  4 indexes with status      keys deleted: 199,998   keys added: 200,000   written to the indexes: 1,647 MB

3. Unfinished changes stay in the cache. One updateMany over 200,000 orders of about 2 KB, and a cache of 256 MB:
  in one transaction      paid:       0   tried 3 times in 21.0 s   WriteConflict: -31800: oldest pinned transaction ID rolled back for eviction
  1,000 per transaction   paid: 200,000   in 6.9 s

4. Only writes are checked for conflicts. 200 customers with $100 in two wallets, and two payments of $100 at the same time:
  read, then write         payments accepted: 400   refused:   0   started over: 0   customers below zero: 200
  check inside the write   payments accepted: 200   refused: 200   started over: 200   customers below zero: 0
```

It takes about a minute and a half. `npm run gotchas -- 2` runs only the second one. The lab starts its own server, with the smallest cache MongoDB
allows, 256 MB, so problems that need a lot of data show up with a little. With a bigger cache, you need more data to see 1 to 3; the fourth doesn't
depend on the cache. In 3, the driver retries the transaction by itself, and the lab stops it after about 12 seconds. A transaction near the limit
can go through on a later try: with orders of 1 KB, one of ours did. Try next: set `START` to 200_000 in `13-gotchas.js`. Do random IDs still read from disk?

## If a port is taken

Change 27017 in `docker-compose.yml` and `order.js`, or 27018 in `docker-compose.yml`, `00-crash.js` and `02-session.js`.

MongoDB and WiredTiger are trademarks of MongoDB, Inc. This project is not affiliated with it.
