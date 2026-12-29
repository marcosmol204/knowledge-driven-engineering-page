"""Builds the site's pages: python3 build.py

The text of each lesson is in src/wiredtiger/<lesson>.html. A lesson
can be read on the site once that file exists. To publish a video, put its YouTube id and length in LESSONS.
Edit here or in src/, never in the built pages. It stops if a local link is broken."""
import os
import re

os.chdir(os.path.dirname(os.path.abspath(__file__)))
YT="https://www.youtube.com/@KnowledgeDrivenEngineering"
GH="https://github.com/marcosmol204/knowledge-driven-engineering-page"; LABS=GH+"/tree/main/wiredtiger/labs"
PL="https://www.youtube.com/playlist?list=PLewcTXHv__l4"
ICON="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%2337352f'/%3E%3Cg fill='none' stroke='%23fff' stroke-width='3.5'%3E%3Cpath d='m15 14.5 7 9.5'/%3E%3Cpath d='M21.5 8 11 18.5' stroke='%2362aef0'/%3E%3Cpath d='M11 8v16'/%3E%3C/g%3E%3C/svg%3E"
CUR=' aria-current="page"'
MARK='<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#37352f"/><g fill="none" stroke="#fff" stroke-width="3.5"><path d="m15 14.5 7 9.5"/><path d="M21.5 8 11 18.5" stroke="#62aef0"/><path d="M11 8v16"/></g></svg>'
YTI='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M5 4.5h14a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4v-7a4 4 0 0 1 4-4Zm5 4v7l6-3.5Z"/></svg>'
# A course's icon takes its colour from the course's class in style.css
def icon(shape): return f'<svg class="course-icon" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="currentColor"/>{shape}</svg>'
WT=icon('<rect x="7" y="7" width="18" height="11" rx="2" fill="#fff"/><rect x="7" y="21" width="18" height="4" rx="2" fill="#fff"/>')
MDB=icon('<path fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d="M13 8c-3 0-3 1.5-3 4s-.5 4-3 4c2.5 0 3 1.5 3 4s0 4 3 4M19 8c3 0 3 1.5 3 4s.5 4 3 4c-2.5 0-3 1.5-3 4s0 4-3 4"/>')
COVER='<div class="cover"></div>'
# A block of code: <pre class="js"> or <pre class="sh">. A plain <pre> is output, and stays as it is.
LANGS={"js":("JavaScript",r"""(?P<c>//.*)|(?P<s>"[^"]*")|(?P<k>\b(?:const|let|await|for|of|while|if|break|return|true)\b)|(?P<f>\w+(?=\())|(?P<n>\b\d+\b)"""),
"sh":("Terminal",r"(?P<c>#.*)")}
def code(m):
    label,tokens=LANGS[m[1]]
    text=re.sub(tokens,lambda t:f'<span class="{t.lastgroup}">{t[0]}</span>',m[3])
    name=m[2] or f' aria-label="{label} code"'
    return f'<div class="code"><p>{label}</p><pre tabindex="0"{name}>{text}</pre></div>'
def page(path,title,desc,body,root,here="",course=""):
    body=re.sub(r'<pre class="(js|sh)"(.*?)>(.*?)</pre>',code,body,flags=re.S)
    nav="\n".join(f'    <a href="{h}"{CUR if t==here else ""}>{t}</a>' for t,h in [("Courses",root+"courses/"),("Labs",root+"#labs")])
    open(path,"w").write(f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:type" content="website">
<link rel="icon" href="{ICON}">
<link rel="stylesheet" href="{root}style.css">
<!-- Cloudflare Web Analytics --><script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{{"token": "66fa91776c9a4cda9019a39ac35532bd"}}'></script><!-- End Cloudflare Web Analytics -->
</head>
<body{f' class="{course}"' if course else ''}>
<header class="wrap top">
  <a class="brand" href="{root or "./"}">{MARK}Knowledge Driven Engineering</a>
  <nav aria-label="Main">
{nav}
    <a class="icon" href="{YT}" aria-label="YouTube">{YTI}</a>
  </nav>
</header>
<main>
{body.strip()}
</main>
<footer class="wrap">
  <nav class="links" aria-label="Footer">
    <a href="{YT}">YouTube</a>
    <a href="{GH}">GitHub</a>
  </nav>
  <p>MongoDB and WiredTiger are trademarks of MongoDB, Inc. This project is not affiliated with it.</p>
</footer>
</body>
</html>
''')

# id, name, question, YouTube id ("" until it is published), length, lab ("" until it is published)
LESSONS=[("start","Start here","MongoDB crashed right after a save. Is the order lost?","sF6qJaogKNo","3:04","#0-the-crash"),
("connection","Connection","500 client connections. How many reach the engine?","unUFcC0EwBw","3:38","#1-the-connection"),
("session","Session","What does the database hold while your code waits?","FPbZECKcmPI","3:15","#2-the-session"),
("cursor","Cursor","Your loop died with CursorNotFound. Who lost your place?","T_1XLhxOB9U","3:23","#3-the-cursor"),
("btree","B-tree","Why is findById fast, and another find slow?","sLC2jfIKc9I","3:22","#4-the-b-tree"),
("update-chains","Update chains","Why does one counter cause 40,000 write conflicts?","kTdNMhDOiCc","3:31","#5-the-update-chain"),
("transactions","Transactions","Why does a report count 14,076 orders when you have 10,000?","bMdQRtVVDb8","3:46","#6-the-transaction"),
("cache","Cache","Why does a change in memory wait for the disk?","ieX3f30x1h8","3:21","#7-the-cache"),
("blocks","Blocks","You deleted half the orders. Why is the file the same size?","EfnLypH-0y0","3:12","#8-the-blocks"),
("reconciliation","Reconciliation","You deleted half your orders. Why did the file get bigger?","w1PlDNiM18Y","3:33","#9-reconciliation"),
("history-store","History store","Why is WiredTigerHS.wt bigger than your data?","gtvxH95PLks","3:49","#10-the-history-store"),
("checkpoints","Checkpoints","Would a save every 5 seconds make your orders safer?","c9t7gfH2FPA","3:47","#11-the-checkpoint"),
("journal","Journal","The commit returned success. Does it survive a crash?","Y8n0kmfnwnY","3:16","#12-the-journal"),
# After the 12 concepts: WiredTiger in practice
("gotchas","Gotchas","Your transaction worked. Why is the customer overdrawn?","ORgSxb1HU-U","5:24","#gotchas")]
CONCEPTS=12
# The MongoDB course, in order; only what is out: id, name, question, YouTube id, length, lab
MGH=GH+"/tree/main/mongodb/labs"; MPL="https://www.youtube.com/playlist?list=PLZl-hTxba1K8"
MONGO=[("start","Start here","We killed the server right after a sale. Is the order gone?","w2NsxAPhOwM","1:50","#0-failover"),
("client-connections","Client connections","What does each client connection cost MongoDB?","rbfBlPqLec4","3:31","#1-client-connections")]
RAIL="""  <script>
    // Marks the part being read: the last heading above the upper third of the window.
    const links = [...document.querySelectorAll(".rail a")], parts = links.map(a => document.querySelector(a.hash))
    const mark = () => {
      const at = parts.findLastIndex(h => h.getBoundingClientRect().top < innerHeight / 3)
      links.forEach((a, i) => i === at ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current"))
    }
    addEventListener("scroll", mark, { passive: true })
    mark()
  </script>"""
def place(n): return f"lesson {n} of {CONCEPTS}" if n<=CONCEPTS else "in practice"
READY=[l for l in LESSONS if os.path.exists(f"src/wiredtiger/{l[0]}.html")]
def ready(id): return any(l[0]==id for l in READY)
def link(l,base=""):
    """Where a lesson opens: its page, or its video while there is no page, or nowhere yet."""
    return f"{base}{l[0]}.html" if ready(l[0]) else f"https://youtu.be/{l[3]}" if l[3] else ""
def row(n,l):
    id,name,q,v,t,lab=l
    k=f'<a href="{id}.html" aria-label="Read {name}">Read</a> ' if ready(id) else "<span></span> "
    k+=f'<a href="https://youtu.be/{v}" aria-label="Watch {name}, {t}">Watch ({t})</a>' if v else "<span>Video coming</span>"
    if lab:k+=f' <a href="{LABS}{lab}" aria-label="{name} lab">Lab</a>'
    return f'''      <li id="{id}">
        <span class="n">{n if 0<n<=CONCEPTS else ""}</span>
        <div><h3>{name}</h3><p>{q}</p></div>
        <div class="links">{k}</div>
      </li>'''
num={l[0]:(i,l[1]) for i,l in enumerate(LESSONS)}
def m(id,here,base):
    i,n=num[id]
    to=link(LESSONS[i],base)
    if not to: return f'      <span class="part {id}"><span class="n">{i}</span>{n}</span>'
    return f'      <a class="part {id}" href="{to}"{CUR if id==here else ""}><span class="n">{i}</span>{n}</a>'
j="\n".join
def engine(here="",base="",css="wrap map"): return f'''<nav class="{css}" aria-label="Map of the engine">
    <div class="memory">
{j(m(i,here,base) for i in ["connection","session","cursor","btree","update-chains","transactions","cache","reconciliation","checkpoints"])}
    </div>
    <div class="disk">
      <p>On disk</p>
{j(m(i,here,base) for i in ["blocks","history-store","journal"])}
    </div>
  </nav>'''
first=LESSONS[0][3]
watch_first=f'<a class="button" href="https://youtu.be/{first}">Watch the first video</a>'
page("index.html","Knowledge Driven Engineering: free courses on engineering internals",
"Free courses on what happens underneath your code. Start with WiredTiger, the storage engine behind MongoDB: lessons to read and watch, and labs you can run.",f'''
  <div class="hero wrap">
    <h1>Code is cheap.<br>Decisions aren't.</h1>
    <p class="lead">Free courses on what happens underneath your code, for backend and fullstack engineers. Watch or read a lesson, then run its lab on your own machine.</p>
    <div class="links">{watch_first} <a href="courses/">See all courses</a></div>
  </div>

  <section class="wrap" aria-labelledby="courses">
    <h2 id="courses">Courses</h2>
    <div class="cards gallery">
      <article class="wiredtiger" id="wiredtiger">
        {COVER}
        <div class="text">
          {WT}
          <h3><a href="wiredtiger/">The Engine Behind MongoDB</a></h3>
          <p>WiredTiger is the storage engine inside MongoDB. Learn its twelve parts one at a time, and see why your database behaves the way it does.</p>
          <p class="state"><span class="tag">All 12 core concepts are out, each with a video and a lab</span></p>
          <a class="button" href="wiredtiger/">Open the course</a>
        </div>
      </article>
      <article class="mongodb" id="mongodb">
        {COVER}
        <div class="text">
          {MDB}
          <h3><a href="mongodb/">Really Understand MongoDB</a></h3>
          <p>Follow one order from one server to a replica set to a sharded cluster, and learn what to decide at each step.</p>
          <p class="state"><span class="tag">Just started: the first concept is out, with its lab</span></p>
          <a class="button" href="mongodb/">Open the course</a>
        </div>
      </article>
    </div>
  </section>

  <section aria-labelledby="labs">
    <div class="wrap">
      <h2 id="labs">Labs</h2>
      <p class="note">Don't take our word for it. Each lab is a short script that runs against a real MongoDB in Docker. <a href="wiredtiger/#labs">Set up the labs</a></p>
      <div class="cards three wiredtiger">
        <article>
          <span class="tag">WiredTiger</span>
          <h3>Is the order lost after a crash?</h3>
          <pre tabindex="0" aria-label="The crash lab"><b>$ npm run 0</b>
order.save() returned: paid
mongod crashed
mongod restarted, findById says: paid</pre>
          <a href="{LABS}#0-the-crash">Crash lab on GitHub</a>
        </article>
        <article>
          <span class="tag">WiredTiger</span>
          <h3>How many connections reach the engine?</h3>
          <pre tabindex="0" aria-label="The connection lab"><b>$ npm run 1</b>
client connections: 503
WiredTiger opened: 1</pre>
          <a href="{LABS}#1-the-connection">Connection lab on GitHub</a>
        </article>
        <article>
          <span class="tag">WiredTiger</span>
          <h3>What does an open transaction keep?</h3>
          <pre tabindex="0" aria-label="The session lab"><b>$ npm run 2</b>
500 connections, idle
WiredTiger sessions: 26
100 transactions, left open
WiredTiger sessions: 124</pre>
          <a href="{LABS}#2-the-session">Session lab on GitHub</a>
        </article>
      </div>
    </div>
  </section>

  <section class="wrap" aria-labelledby="follow">
    <h2 id="follow">Follow along</h2>
    <div class="cards follow">
      <a href="{YT}">{YTI}<span><b>YouTube</b>The full lessons, in course order</span></a>
    </div>
  </section>''',"")

page("wiredtiger/index.html","The Engine Behind MongoDB: WiredTiger Internals, a free course",
"A free course on WiredTiger, the storage engine inside MongoDB: twelve core concepts to read or watch, and labs you can run.",f'''
  {COVER}
  <div class="wrap head">
    {WT}
    <h1>The Engine Behind MongoDB</h1>
    <p class="lead">A free course on WiredTiger, the storage engine inside MongoDB. Twelve core concepts, to read or to watch, with labs to check it yourself. No WiredTiger experience needed.</p>
    <div class="links">{watch_first} <a href="{PL}">Playlist on YouTube</a> <a href="#labs">Run the labs</a></div>
  </div>

  {engine()}

  <section class="wrap" aria-labelledby="lessons">
    <h2 id="lessons">Lessons</h2>
    <p class="note">Take them in order: each one builds on the ones before it. All twelve are ready to read and to watch, each with its lab. The last lesson puts them into practice.</p>
    <ol class="lessons">
{j(row(n,l) for n,l in enumerate(LESSONS))}
    </ol>
  </section>

  <section class="wrap" aria-labelledby="labs">
    <h2 id="labs">Labs</h2>
    <p class="note">You need Docker and Node.js 20.19 or newer. Set up once:</p>
    <pre class="sh" aria-label="Set up the labs">git clone {GH}.git
cd knowledge-driven-engineering-page/wiredtiger/labs
npm install
npm run up      # starts MongoDB 8.0 in Docker
npm run 0       # runs a lab by its number
npm run down    # stops MongoDB and deletes the labs' data</pre>
    <div class="pair">
      <div>
        <h3>0. The crash</h3>
        <p>MongoDB confirms a payment and crashes. The data files say pending, but the restarted server says paid.</p>
        <pre tabindex="0" aria-label="Output of the crash lab">order.save() returned: paid
mongod crashed
a copy opened without its journal says: pending
mongod restarted, findById says: paid</pre>
        <p class="links"><a href="{LABS}#0-the-crash">Crash lab on GitHub</a></p>
      </div>
      <div>
        <h3>1. The connection</h3>
        <p>The client connections climb past 500. The engine was opened once.</p>
        <pre tabindex="0" aria-label="Output of the connection lab">                       clients  WiredTiger opened
One instance                 3                  1
Five more, pools full      503                  1
After 500 findById         514                  1</pre>
        <p class="links"><a href="{LABS}#1-the-connection">Connection lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>2. The session</h3>
        <p>Idle connections take no session from the engine. A transaction keeps one until it ends.</p>
        <pre tabindex="0" aria-label="Output of the session lab">                               clients  WiredTiger sessions
500 connections, idle              503                   26
100 findById, one by one           514                   26
100 transactions, left open        519                  124</pre>
        <p class="links"><a href="{LABS}#2-the-session">Session lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>3. The cursor</h3>
        <p>Paused loops keep no cursor open in the engine. A slow loop loses its place, unless it keeps its own.</p>
        <pre tabindex="0" aria-label="Output of the cursor lab">100 loops, paused          MongoDB cursors: 100   WiredTiger cursors:   8

for await (find)   stopped after 16933 orders, CursorNotFound
after the last _id finished, 40000 orders</pre>
        <p class="links"><a href="{LABS}#3-the-cursor">Cursor lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>4. The B-tree</h3>
        <p>A search by ID reads one order. A search by a field without an index reads half a million, until it gets a tree of its own.</p>
        <pre tabindex="0" aria-label="Output of the B-tree lab">findById(id)              orders read:       1   pages from disk:    4
findOne({{ trackingCode }}) orders read: 500,000   pages from disk: 2252
the same, with an index   orders read:       1   pages from disk:    4</pre>
        <p class="links"><a href="{LABS}#4-the-b-tree">B-tree lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>5. The update chain</h3>
        <p>The same order gives two answers, and both are right. Then one counter meets 20,000 payments, and so do a hundred.</p>
        <pre tabindex="0" aria-label="Output of the Update chain lab">After the update, you read: paid   the report, still running, reads: pending

1 counter     payments counted: 20,000   write conflicts: 40,861
100 counters  payments counted: 20,000   write conflicts:  1,098</pre>
        <p class="links"><a href="{LABS}#5-the-update-chain">Update chain lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>6. The transaction</h3>
        <p>A report counts more orders than the shop has. Then one snapshot makes the numbers agree, until it gets too old.</p>
        <pre tabindex="0" aria-label="Output of the Transaction lab">Two counts, no transaction:  pending 9,970 + paid 4,106 = 14,076
Two counts, one snapshot:    pending 9,957 + paid    43 = 10,000</pre>
        <p class="links"><a href="{LABS}#6-the-transaction">Transaction lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>7. The cache</h3>
        <p>The same 2,000 writes a second on a slow disk and on a fast one. On the slow one, the requests end up writing pages themselves.</p>
        <pre tabindex="0" aria-label="Output of the Cache lab">35 to 40 seconds in    half of the writes took under   pages written by requests
a slow disk                                 142.8 ms                       1,872
a fast disk                                   0.6 ms                           0</pre>
        <p class="links"><a href="{LABS}#7-the-cache">Cache lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>8. The blocks</h3>
        <p>Half of the orders are deleted, and the file keeps its size. Then compact gives the space back.</p>
        <pre tabindex="0" aria-label="Output of the Block lab">saved                    file: 275.1 MB   free inside it:   0.0 MB
deleted the older half   file: 275.1 MB   free inside it: 137.4 MB</pre>
        <p class="links"><a href="{LABS}#8-the-blocks">Block lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>9. Reconciliation</h3>
        <p>Half of the orders are deleted. On one server the file keeps its size. On a replica set it grows, because the deleted orders are written again.</p>
        <pre tabindex="0" aria-label="Output of the Reconciliation lab">             before     after      written by the delete
one server   109.9 MB   110.0 MB                 0.0 MB
replica set  114.5 MB   172.8 MB                55.9 MB</pre>
        <p class="links"><a href="{LABS}#9-reconciliation">Reconciliation lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>10. The history store</h3>
        <p>One job goes over 20,000 orders, 21 MB in total. The archive grows with what really changed, not with how much you send.</p>
        <pre tabindex="0" aria-label="Output of the History store lab">                                      archive grew
10 passes, new content each time          249.3 MB
10 passes, only the status                 37.4 MB
10 passes, whole order, new status only    44.0 MB
1 pass, new content                        22.3 MB</pre>
        <p class="links"><a href="{LABS}#10-the-history-store">History store lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>11. The checkpoint</h3>
        <p>The same 2,000 changes a second, saved once a minute and every five seconds. A second lab kills the server five times and checks the orders.</p>
        <pre tabindex="0" aria-label="Output of the Checkpoint lab">a save every 60 s   checkpoints:  2   written:  57.8 MB
a save every  5 s   checkpoints: 14   written: 312.1 MB

crash 1, after 33,419 changes   orders: 50,000   in the index: 50,000</pre>
        <p class="links"><a href="{LABS}#11-the-checkpoint">Checkpoint lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>12. The journal</h3>
        <p>300 payments are confirmed, then the server is killed at once. With the journal wait, they all survive. The lab syncs the journal every 500 ms, not the default 100.</p>
        <pre tabindex="0" aria-label="Output of the Journal lab">  w: 1, j: false      0 of 300 still there
  w: 1, j: true     300 of 300 still there</pre>
        <p class="links"><a href="{LABS}#12-the-journal">Journal lab on GitHub</a></p>
      </div>
      <div class="full">
        <h3>Gotchas</h3>
        <p>Four rules that code can't see: random IDs, an index on a field that changes, one huge transaction, and two payments that never meet. Run it with <code>npm run gotchas</code>.</p>
        <pre tabindex="0" aria-label="Output of the Gotchas lab">200 customers with $100, two payments of $100 each at the same time:
read, then write         accepted: 400   customers below zero: 200
check inside the write   accepted: 200   customers below zero:   0</pre>
        <p class="links"><a href="{LABS}#gotchas">Gotchas lab on GitHub</a></p>
      </div>
    </div>
  </section>''',"../",course="wiredtiger")

names=" ".join(f'<li>{f"""<a href="{link(l,"../wiredtiger/")}">{l[1]}</a>""" if link(l) else l[1]}</li>' for l in LESSONS[1:CONCEPTS+1])
page("courses/index.html","Courses | Knowledge Driven Engineering",
"Every Knowledge Driven Engineering course: WiredTiger, the storage engine behind MongoDB, and Really Understand MongoDB.",f'''
  <div class="wrap head">
    <h1>Courses</h1>
    <p class="lead">Each course opens up one real system and follows it down, one concept at a time. All of them are free.</p>
  </div>
  <div class="wrap">
    <article class="course wiredtiger">
      <div>
        {WT}
        <h2><a href="../wiredtiger/">The Engine Behind MongoDB</a></h2>
        <p class="state"><span class="tag">All 12 core concepts are out, each with a video and a lab</span></p>
        <p class="note">WiredTiger, the storage engine inside MongoDB: how it takes a write, keeps it in memory, and gets it safely to disk.</p>
        <a class="button" href="../wiredtiger/">Open the course</a>
      </div>
      <div>
        <h3>Core concepts</h3>
        <ol class="names">{names}</ol>
        <h3>In practice</h3>
        <ul class="names"><li><a href="../wiredtiger/gotchas.html">Gotchas</a></li></ul>
        <h3>Labs</h3>
        <ul class="names"><li><a href="{LABS}#0-the-crash">The crash</a></li> <li><a href="{LABS}#1-the-connection">The connection</a></li> <li><a href="{LABS}#2-the-session">The session</a></li> <li><a href="{LABS}#3-the-cursor">The cursor</a></li> <li><a href="{LABS}#4-the-b-tree">The B-tree</a></li> <li><a href="{LABS}#5-the-update-chain">The update chain</a></li> <li><a href="{LABS}#6-the-transaction">The transaction</a></li> <li><a href="{LABS}#7-the-cache">The cache</a></li> <li><a href="{LABS}#8-the-blocks">The blocks</a></li> <li><a href="{LABS}#9-reconciliation">Reconciliation</a></li> <li><a href="{LABS}#10-the-history-store">The history store</a></li> <li><a href="{LABS}#11-the-checkpoint">The checkpoint</a></li> <li><a href="{LABS}#12-the-journal">The journal</a></li> <li><a href="{LABS}#gotchas">Gotchas</a></li></ul>
      </div>
    </article>
    <article class="course mongodb">
      <div>
        {MDB}
        <h2><a href="../mongodb/">Really Understand MongoDB</a></h2>
        <p class="state"><span class="tag">Just started: the first concept is out, with its lab</span></p>
        <p class="note">From one server to a sharded cluster: one level up from the engine, the database around it.</p>
        <a class="button" href="../mongodb/">Open the course</a>
      </div>
      <div>
        <h3>Lessons</h3>
        <ul class="names"><li><a href="../mongodb/start.html">Start here</a></li> <li><a href="../mongodb/client-connections.html">Client connections</a></li></ul>
        <h3>Labs</h3>
        <ul class="names"><li><a href="{MGH}#0-failover">Failover</a></li> <li><a href="{MGH}#1-client-connections">Client connections</a></li></ul>
      </div>
    </article>
  </div>''',"../","Courses")

for l in READY:
    id,name,q,v,t,lab=l; n=LESSONS.index(l)
    links=f'<a class="button" href="https://youtu.be/{v}">Watch the video ({t})</a> ' if v else ""
    if lab: links+=f'<a{"" if v else ' class="button"'} href="{LABS}{lab}">Run the lab</a>'
    text=open(f"src/wiredtiger/{id}.html").read().strip()
    # A lesson that is not out yet stays as plain text
    text=re.sub(r'<a href="([\w-]+)\.html">(.*?)</a>',lambda a:a[0] if ready(a[1]) else a[2],text)
    minutes=max(1,round(len(re.sub("<[^>]+>"," ",text).split())/200))
    heads=[]
    def head(h):
        heads.append(h[1]); return f'<h2 id="part-{len(heads)}">{h[1]}</h2>'
    text=re.sub(r"<h2>(.*?)</h2>",head,text)
    around=[]
    if n and ready(LESSONS[n-1][0]): around.append(f'<a rel="prev" href="{LESSONS[n-1][0]}.html"><span>Previous lesson</span><b>{LESSONS[n-1][1]}</b></a>')
    if n+1<len(LESSONS):
        to=LESSONS[n+1]; inside=f"<b>{to[1]}</b>{to[2]}"
        around.append(f'<a rel="next" href="{link(to)}"><span>Next lesson{"" if ready(to[0]) else ", on YouTube"}</span>{inside}</a>' if link(to) else f'<p><span>Next lesson, coming soon</span>{inside}</p>')
    page(f"wiredtiger/{id}.html",f"{name}: {q}" if n else f"{name}: The Engine Behind MongoDB",f"{q} {place(n).capitalize() if n else 'The first lesson'} in The Engine Behind MongoDB, a free course on WiredTiger.",f'''
  <article class="lesson">
    {COVER}
    <header class="wrap">
      {WT}
      <p><a href="./">The Engine Behind MongoDB</a>{f", {place(n)}" if n else ""}</p>
      <h1>{name}</h1>
      <p class="lead">{q}</p>
      <div class="links">{links} <span>{minutes} minute read</span></div>
    </header>
    <div class="wrap columns">
      <nav class="rail" aria-label="In this lesson">
        <ol>
{j(f'          <li><a href="#part-{k}">{h}</a></li>' for k,h in enumerate(heads,1))}
        </ol>
      </nav>
      <div class="prose">
{text}
        <p class="checked">Based on the course's scripts, which were checked against the source code of WiredTiger 12.0.0 and MongoDB 8.0.</p>
      </div>
    </div>
  </article>
  <section class="wrap where" aria-labelledby="where">
    <h2 id="where">{"Where you are" if n else "The map of the engine"}</h2>
    {engine(id,css="map")}
    <nav class="around" aria-label="Lessons">
      {" ".join(around)}
    </nav>
  </section>
{RAIL}''',"../",course="wiredtiger")

def mrow(n,l):
    id,name,q,v,t,lab=l
    return f'''      <li id="{id}">
        <span class="n">{n or ""}</span>
        <div><h3>{name}</h3><p>{q}</p></div>
        <div class="links"><a href="{id}.html" aria-label="Read {name}">Read</a> <a href="https://youtu.be/{v}" aria-label="Watch {name}, {t}">Watch ({t})</a> <a href="{MGH}{lab}" aria-label="{name} lab">Lab</a></div>
      </li>'''
os.makedirs("mongodb",exist_ok=True)
MNAME="Really Understand MongoDB"
page("mongodb/index.html",f"{MNAME}: a free MongoDB internals course",
"A free course on MongoDB for backend engineers, from one server to a sharded cluster: lessons to read and watch, and labs you can run.",f'''
  {COVER}
  <div class="wrap head">
    {MDB}
    <h1>{MNAME}</h1>
    <p class="lead">A free course that follows one shop's order from one server to a replica set to a sharded cluster, so you can decide on indexes, write concern, transactions and shard keys.</p>
    <div class="links"><a class="button" href="https://youtu.be/{MONGO[0][3]}">Watch the first video</a> <a href="{MPL}">Playlist on YouTube</a></div>
  </div>

  <section class="wrap" aria-labelledby="lessons">
    <h2 id="lessons">Lessons</h2>
    <p class="note">35 concepts in three parts. The course has just started: the first concept is out.</p>
    <ol class="lessons">
{j(mrow(n,l) for n,l in enumerate(MONGO))}
    </ol>
  </section>

  <section class="wrap" aria-labelledby="labs">
    <h2 id="labs">Labs</h2>
    <p class="note">You need Docker and Node.js 20.19 or newer. Each lab starts its own MongoDB 8.0, runs, and removes it.</p>
    <pre class="sh" aria-label="Run the labs">git clone {GH}.git
cd knowledge-driven-engineering-page/mongodb/labs
npm install
npm run 0       # runs a lab by its number</pre>
  </section>''',"../",course="mongodb")

for n,l in enumerate(MONGO):
    id,name,q,v,t,lab=l
    text=open(f"src/mongodb/{id}.html").read().strip()
    minutes=max(1,round(len(re.sub("<[^>]+>"," ",text).split())/200))
    heads=[]
    def head(h):
        heads.append(h[1]); return f'<h2 id="part-{len(heads)}">{h[1]}</h2>'
    text=re.sub(r"<h2>(.*?)</h2>",head,text)
    around=[]
    if n: around.append(f'<a rel="prev" href="{MONGO[n-1][0]}.html"><span>Previous lesson</span><b>{MONGO[n-1][1]}</b></a>')
    if n+1<len(MONGO): around.append(f'<a rel="next" href="{MONGO[n+1][0]}.html"><span>Next lesson</span><b>{MONGO[n+1][1]}</b>{MONGO[n+1][2]}</a>')
    else: around.append('<p><span>Next lesson, coming soon</span><b>Operations</b>Your app gave up. Did the query?</p>')
    page(f"mongodb/{id}.html",f"{name}: {q}",f"{q} A lesson of {MNAME}, a free MongoDB course.",f'''
  <article class="lesson">
    {COVER}
    <header class="wrap">
      {MDB}
      <p><a href="./">{MNAME}</a>{f", concept {n} of 35" if n else ""}</p>
      <h1>{name}</h1>
      <p class="lead">{q}</p>
      <div class="links"><a class="button" href="https://youtu.be/{v}">Watch the video ({t})</a> <a href="{MGH}{lab}">Run the lab</a> <span>{minutes} minute read</span></div>
    </header>
    <div class="wrap columns">
      <nav class="rail" aria-label="In this lesson">
        <ol>
{j(f'          <li><a href="#part-{k}">{h}</a></li>' for k,h in enumerate(heads,1))}
        </ol>
      </nav>
      <div class="prose">
{text}
        <p class="checked">Based on the course's scripts, which were checked against the source code of MongoDB 8.0.</p>
      </div>
    </div>
  </article>
  <section class="wrap where">
    <nav class="around" aria-label="Lessons">
      {" ".join(around)}
    </nav>
  </section>
{RAIL}''',"../",course="mongodb")

# Self-check: every local link and anchor exists, and no id is used twice.
pages=["index.html","courses/index.html","wiredtiger/index.html"]+[f"wiredtiger/{l[0]}.html" for l in READY]+["mongodb/index.html"]+[f"mongodb/{l[0]}.html" for l in MONGO]
for f in pages:
    h=open(f).read(); ids=re.findall(r' id="([^"]+)"',h)
    assert len(ids)==len(set(ids)),f"{f}: an id is used twice"
    for u in re.findall(r'(?:href|src)="([^"]+)"',h):
        if u.startswith(("http","data:")): continue
        path,_,a=u.partition("#"); t=os.path.normpath(os.path.join(os.path.dirname(f),path)) if path else f
        if os.path.isdir(t): t=os.path.join(t,"index.html")
        assert os.path.exists(t),f"{f}: broken link {u}"
        assert not a or f' id="{a}"' in open(t).read(),f"{f}: broken anchor {u}"
print(len(pages),"pages built, local links ok")
