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

## If a port is taken

Change 27017 in `docker-compose.yml` and `order.js`, or 27018 in `docker-compose.yml` and `00-crash.js`.

MongoDB and WiredTiger are trademarks of MongoDB, Inc. This project is not affiliated with it.
