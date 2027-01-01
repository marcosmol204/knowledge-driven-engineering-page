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
| `npm run 3` | #3 Query shape | Which queries MongoDB counts as the same, and which costs the most in total |
| `npm run 4` | #4 Documents | The same orders with items embedded and referenced, read and changed |
| `npm run 5` | #5 Indexes | A collection scan against an index search, pages loaded from disk, and what each kind of index stores |
| `npm run 6` | #6 Compound indexes | One query with three orders of the same three fields, and the filters that skip the first field |
| `npm run 7` | #7 Multikey indexes | How many index entries an array makes, what that costs on a save, and a range on an array with and without `$elemMatch` |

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

## 3. Query shape

`npm run 3`:

```
query                    found   queryHash   planCacheKey   queryShapeHash
first                       20    191B02CD    EB9B49B9      A689B29F
other values                 0    191B02CD    EB9B49B9      A689B29F
other order of fields       20    191B02CD    EB9B49B9      6B807BA4
$in with one value          20    191B02CD    EB9B49B9      7F603825
$in with three values       60    D72C3E28    52031558      7F603825
customer as text             0    191B02CD    EB9B49B9      A34431E9
a sort added                20    12B91D00    382A6460      650FAC5E
one more field              19    85906F4F    4CD4D963      D3105E1B

by queryHash        times   each (ms)   total (ms)   over 100 ms?
23494D1A query      3000         3         9007     no: never logged
6B3E65BC command       1      4275         4275     yes: in the slow log

processor time of the searches: 11.7 s without the index, 0.1 s with it   (from the run of 2026-12-29)

with an index on customer: the same 3,000 searches take 5 ms in total

$queryStats: 0 entries
```

## 4. Documents

`npm run 4`:

```
work                       items  commands   reply KB   server cpu ms   app ms
read, embedded                 5       1.0        0.6        0.017       0.42
read, referenced               5       2.0        0.9        0.057       0.49
change one item, embedded      5       1.0        0.0        0.048       0.42
change one item, ref.          5       1.0        0.0        0.038       0.45
read the status, embedded      5       1.0        0.1        0.021       0.38
read the status, ref.          5       1.0        0.2        0.016       0.45
read, embedded               100       1.0        8.9        0.018       0.46
read, referenced             100       2.0       12.6        0.104       0.62
change one item, embedded    100       1.0        0.0        0.054       0.40
change one item, ref.        100       1.0        0.0        0.034       0.41
read the status, embedded    100       1.0        0.1        0.018       0.46
read the status, ref.        100       1.0        0.2        0.014       0.41
read, embedded              5000       1.0      448.3        0.079       4.06
read, referenced            5000       2.0      624.2        2.617       9.80
change one item, embedded   5000       1.0        0.0        0.941       1.36
change one item, ref.       5000       1.0        0.0        0.034       0.49
read the status, embedded   5000       1.0        0.1        0.037       0.46
read the status, ref.       5000       1.0        0.2        0.017       0.49

refused after 179000 items, at 15.9 MB: 10334 BSONObj size: 16808924 (0x1007BDC) is invalid. Size must be between 0 and 16793600(16MB)
```

## 5. Indexes

`npm run 5` (the first part; it goes on to print what each of the seven kinds of index stores):

```
collection: MB of documents 55.0  MB on disk 3.9  average bytes 275
cold, no index       docs examined: 200000  pages read into the cache: 485  MB: 56.56
cold, with index     docs examined: 20  pages read into the cache: 22  MB: 2.38
query                              plan                       returned     keys     docs     cpu ms    app ms
no index                           COLLSCAN                         20        0   200000     39.900     41.95
index on customer                  IXSCAN>FETCH                     20       20       20      0.043      0.73
index on customer, total           IXSCAN>FETCH                     20       20       20      0.042      0.78
only customer and total            IXSCAN>PROJECTION_COVERED        20       20        0      0.041      0.42
same, but _id comes back too       IXSCAN>FETCH>PROJECTION_SIMPLE       20       20       20      0.049      0.40

query                              plan                       returned     keys     docs     cpu ms    app ms
failed: collection scan            COLLSCAN                      10000        0   200000     41.414     65.67
failed: index on status            IXSCAN>FETCH                  10000    10000    10000      6.923     27.58
failed: MongoDB's own choice       IXSCAN>FETCH                  10000    10000    10000      7.034     28.92
paid: collection scan              COLLSCAN                     190000        0   200000     21.759    545.29
paid: index on status              IXSCAN>FETCH                 190000   190000   190000     33.758    577.29
paid: MongoDB's own choice         IXSCAN>FETCH                 190000   190000   190000     33.883    585.79

query                              plan                       returned     keys     docs     cpu ms    app ms
failed totals: index + records     IXSCAN>FETCH>PROJECTION_SIMPLE    10000    10000    10000      6.968     13.88
failed totals: index alone         IXSCAN>PROJECTION_COVERED     10000    10000        0      3.479      8.95

plain      plan: EXPRESS_IXSCAN  keys: 1  index files: _id_
clustered  plan: EXPRESS_CLUSTERED_IXSCAN  keys: 0  index files: none
```

## 6. Compound indexes

`npm run 6`: one store's 20 newest orders over a total, with each order of (store, date, total):

```
total > 500: 9925 orders of store 3 match
index                        plan                         ret     keys     docs sorted MB     cpu ms
store, date, total           IXSCAN>FETCH>LIMIT            20       41       20      0.00      0.064
store, total, date           IXSCAN>SORT>FETCH             20     9925       20      0.00      3.722
date, store, total           IXSCAN>FETCH>LIMIT            20      407      407      0.00      0.255

total > 998: 18 orders of store 3 match
store, date, total           IXSCAN>FETCH>LIMIT            18    20001       18      0.00     12.620
store, total, date           IXSCAN>SORT>FETCH             18       18       18      0.00      0.058
date, store, total           IXSCAN>FETCH>LIMIT            18   200000   200000      0.00    102.249

filter on store            IXSCAN>FETCH     returned 100  keys 100  docs 100
filter on store and date   IXSCAN>FETCH     returned 50  keys 50  docs 50
filter on store and total  IXSCAN>FETCH     returned 48  keys 101  docs 48
filter on date             COLLSCAN         returned 499  keys 0  docs 1000
filter on total            COLLSCAN         returned 495  keys 0  docs 1000
```

## 7. Multikey indexes

`npm run 7`: the index entries an array makes, what each write changes, and two range conditions on one array:

```
indexMaxNumGeneratedKeysPerDocument 100000

items  entries/order  index MB  insert ms (no index)  insert ms (index)
1                  1      0.03                 0.017              0.015
50                50      0.54                 0.018              0.051
500              500      5.40                 0.045              0.508

change the status            keys inserted 0  keys deleted 0
change one item's quantity   keys inserted 0  keys deleted 0
add one item                 keys inserted 1  keys deleted 0
change one item's product    keys inserted 1  keys deleted 1
delete the order             keys deleted 502

items 1,1,1,2 -> 2 entries

one product                    IXSCAN>FETCH                       returned    500  keys    500  docs    500  cpu ms 0.34   {"items.sku":["[42, 42]"]}
any of five products           IXSCAN>FETCH                       returned    900  keys   2505  docs    900  cpu ms 0.88   {"items.sku":["[1, 1]","[14, 14]","[27, 27]","[40, 40]","[53, 53]"]}
only the product field back    IXSCAN>FETCH>PROJECTION_DEFAULT    returned    500  keys    500  docs    500  cpu ms 0.51   {"items.sku":["[42, 42]"]}
price over 400, under 410      IXSCAN>FETCH                       returned  93400  keys 205000  docs  93400  cpu ms 92.99   {"items.price":["[-inf.0, 410)"]}
same, with $elemMatch          IXSCAN>FETCH                       returned   4500  keys   4500  docs   4500  cpu ms 4.82   {"items.price":["(400, 410)"]}

shelf entries 8
{"items.name":"milk"} keys 3 docs 3 returned 3
{"items.name":{"$in":["apple","milk"]}} keys 7 docs 3 returned 3
{"items.price":{"$gt":400,"$lt":410}} bounds ["[-inf.0, 410)"] keys 3 docs 3 orders 3,1,2
{"items":{"$elemMatch":{"price":{"$gt":400,"$lt":410}}}} bounds ["(400, 410)"] keys 1 docs 1 orders 2

two arrays in one index: cannot index parallel arrays [sizes] [tags]
one document, 200,000 values: 200000 entries
```

Unofficial, not affiliated with MongoDB.
