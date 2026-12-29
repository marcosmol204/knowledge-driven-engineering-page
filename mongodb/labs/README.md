# Labs: Really Understand MongoDB

Each lab starts its own MongoDB 8.0.40 in Docker, runs, and removes it. You need Docker and Node.js 20 or later.

```
npm install
npm run 0
```

| Lab | Video | What it shows |
|---|---|---|
| `npm run 0` | Start here | Save an order, kill the primary, read it from the new primary |
| `npm run 1` | #1 Client connections | What 100, 1,000 and 5,000 open connections cost the server |
| `npm run 1:pool` | #1 Client connections | A pool of 10 against a pool of 100 |
| `npm run 2` | #2 Operations | Give up on a slow query in three ways, and watch the server |

The numbers below are from one Mac. Yours will differ.

## 0. Failover

```
write concern by default: {"w":"majority","wtimeout":0}
election timeout:         10000 ms
saved:                    {"acknowledged":true,"insertedId":1}
killed the primary, mongo1
read after 10.3 s:  {"_id":1,"customer":7,"status":"paid","from":"mongo2:27017"}
```

## 1. Client connections

`npm run 1`:

```
before                             2 connections   2 active    51 threads  201 MB  
1 instance, one findById each    105 connections   3 active   154 threads  218 MB  173 KB each
10 instances, one findById each  1023 connections  12 active  1072 threads  343 MB  143 KB each
50 instances, one findById each  5103 connections  52 active  5151 threads  844 MB  129 KB each
50 instances, a report each     5103 connections  52 active  5151 threads  889 MB  138 KB each
all closed                         3 connections   2 active    51 threads  599 MB  

open files      1024   most connections     409
open files     64000   most connections   25600
open files   1048576   most connections   39321
```

`npm run 1:pool`:

```
Searches that read all 20,000 orders (no index): the work is the processor's
  pool    2     451 a second   half answered in  1062 ms   the other instance's findById    1.6 ms   cores busy 1.7
  pool   10     570 a second   half answered in   904 ms   the other instance's findById    0.8 ms   cores busy 2.0
  pool  100     570 a second   half answered in   955 ms   the other instance's findById    5.1 ms   cores busy 2.0
  pool  500     551 a second   half answered in   962 ms   the other instance's findById    4.7 ms   cores busy 1.9
Requests that only wait 20 ms on the server, as for a disk
  pool    2      82 a second   half answered in  5822 ms   the other instance's findById    1.1 ms   cores busy 0.1
  pool   10     417 a second   half answered in  1269 ms   the other instance's findById    0.8 ms   cores busy 0.5
```

## 2. Operations

The queries are slow on purpose, so that there is time to give up on them.

```
slow-operation threshold 100 ms
defaultMaxTimeMS         0

read, alone:
  takes 8.3 s
read app timer 1 s                 app heard app timer at 1.0 s | running 0.2 s later: 1 | server: finished after 8.3 s
read socketTimeoutMS 1000          app heard MongoNetworkTimeoutError at 2.0 s | running 0.2 s later: 0 | server: ClientDisconnect after 1.0 s; ClientDisconnect after 1.0 s
read maxTimeMS 1000                app heard MaxTimeMSExpired at 1.0 s | running 0.2 s later: 0 | server: MaxTimeMSExpired after 1.0 s

write, alone:
  takes 7.8 s
write app timer 1 s                app heard app timer at 1.0 s | running 0.2 s later: 1 | server: finished after 7.6 s; orders left changed: 3000 of 3000
write socketTimeoutMS 1000         app heard MongoNetworkTimeoutError at 1.0 s | running 0.2 s later: 1 | server: finished after 7.5 s; orders left changed: 3000 of 3000
write maxTimeMS 1000               app heard MaxTimeMSExpired at 1.0 s | running 0.2 s later: 0 | server: MaxTimeMSExpired after 1.0 s; orders left changed: 388 of 3000

The customer tries again: 4 requests, each given up after 1 s by the app's own timer
  after 1 s: 1 copies running
  after 2 s: 2 copies running
  after 3 s: 3 copies running
  after 4 s: 4 copies running
  each took: 14.9, 15.2, 15.0, 15.3 s
```

Unofficial, not affiliated with MongoDB.
