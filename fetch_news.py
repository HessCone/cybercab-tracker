#!/usr/bin/env python3
"""Pull recent Cybercab / Tesla Robotaxi headlines into data/news.json.

Stdlib only. No API keys. Reads public RSS feeds, dedupes, and keeps the
latest items. Does not touch latest.json, history.json, vins.json, or miles.json.
If every feed fails or nothing matches, the existing news.json is left as-is.
"""
import json
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
OUT = os.path.join(DATA, "news.json")
KEEP = 15
UA = "cybercab-tracker/1.0 (+https://hesscone.github.io/cybercab-tracker/)"

# Google News search is already scoped. The publisher feeds are filtered below.
FEEDS = [
    {
        "url": "https://news.google.com/rss/search?q=Cybercab+OR+%22Tesla+Robotaxi%22&hl=en-US&gl=US&ceid=US:en",
        "source": "Google News",
        "filtered": False,
    },
    {"url": "https://www.teslarati.com/feed/", "source": "Teslarati", "filtered": True},
    {"url": "https://electrek.co/feed/", "source": "Electrek", "filtered": True},
    {"url": "https://www.notateslaapp.com/rss", "source": "Not a Tesla App", "filtered": True},
]

# Supplemental feeds only. Google News is already a Cybercab / Robotaxi search.
KEYWORDS = re.compile(
    r"cybercab|robotaxi|unsupervised|full self-driving|\bfsd\b|self-driving",
    re.I,
)


def fetch(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/rss+xml, application/xml, text/xml, */*"})
            with urllib.request.urlopen(req, timeout=25) as r:
                return r.read()
        except Exception as e:
            last = e
            if i == tries - 1:
                raise
            time.sleep(1.5 * (i + 1))
    raise last


def local(tag):
    return tag.rsplit("}", 1)[-1]


def text_of(el):
    if el is None:
        return ""
    return "".join(el.itertext()).strip()


def child(item, name):
    for el in item:
        if local(el.tag) == name:
            return el
    return None


def parse_date(raw):
    if not raw:
        return None
    raw = raw.strip()
    try:
        dt = parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0)
    except (TypeError, ValueError, IndexError):
        pass
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0)
    except ValueError:
        return None


def norm_title(title):
    t = title.lower()
    t = re.sub(r"\s+-\s+[^-]+$", "", t)
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def clean_title(title, source):
    title = re.sub(r"\s+", " ", title).strip()
    if source:
        suffix = " - " + source
        if title.lower().endswith(suffix.lower()):
            title = title[: -len(suffix)].strip()
    return title


def parse_feed(blob, default_source):
    root = ET.fromstring(blob)
    items = [el for el in root.iter() if local(el.tag) == "item"]
    if not items:
        items = [el for el in root.iter() if local(el.tag) == "entry"]
    out = []
    for item in items:
        title = text_of(child(item, "title"))
        link_el = child(item, "link")
        link = ""
        if link_el is not None:
            link = (link_el.get("href") or text_of(link_el) or "").strip()
        source_el = child(item, "source")
        source = text_of(source_el) if source_el is not None else ""
        if not source:
            source = default_source
        published = text_of(child(item, "pubDate")) or text_of(child(item, "published")) or text_of(child(item, "updated")) or text_of(child(item, "date"))
        desc = text_of(child(item, "description")) or text_of(child(item, "summary"))
        if not title or not link:
            continue
        if not link.startswith("http://") and not link.startswith("https://"):
            continue
        out.append({
            "title": clean_title(title, source),
            "source": source.strip() or default_source,
            "date": parse_date(published),
            "link": link,
            "blob": f"{title} {desc}",
        })
    return out


def main():
    os.makedirs(DATA, exist_ok=True)
    collected = []
    errors = []
    for feed in FEEDS:
        try:
            blob = fetch(feed["url"])
            rows = parse_feed(blob, feed["source"])
            if feed["filtered"]:
                rows = [r for r in rows if KEYWORDS.search(r["blob"])]
            collected.extend(rows)
            print(f"ok {feed['source']}: {len(rows)}")
        except Exception as e:
            errors.append(f"{feed['source']}: {e}")
            print(f"fail {feed['source']}: {e}", file=sys.stderr)

    ranked = [r for r in collected if r["date"]]
    ranked.sort(key=lambda r: r["date"], reverse=True)
    seen = set()
    items = []
    for r in ranked:
        key = norm_title(r["title"])
        if not key or key in seen:
            continue
        seen.add(key)
        items.append({
            "title": r["title"],
            "source": r["source"],
            "date": r["date"].isoformat().replace("+00:00", "Z"),
            "link": r["link"],
        })
        if len(items) >= KEEP:
            break

    if not items:
        print("No headlines collected; leaving data/news.json unchanged.", file=sys.stderr)
        for err in errors:
            print(err, file=sys.stderr)
        sys.exit(1)

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    payload = {
        "updated_at": now,
        "about": "Recent headlines about Cybercab and Tesla Robotaxi. Written by fetch_news.py from public RSS feeds. The Texas DMV updater does not touch this file.",
        "items": items,
    }
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f:
        json.dump(payload, f, indent=2)
        f.write("\n")
    os.replace(tmp, OUT)
    print(f"{now} wrote {len(items)} headlines")


if __name__ == "__main__":
    main()
