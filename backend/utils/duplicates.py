"""Automatic duplicate-complaint detection.

Two complaints are "possible duplicates" when they describe the same kind of
problem in the same area at about the same place. We score a candidate with
three signals and keep matches above a threshold:

    score = 0.5 * landmark similarity
          + 0.3 * title/description similarity
          + 0.2 * proximity (distance between the two coordinates)

Only open complaints (Pending / In Progress) from the last few days are
considered: a problem that was already resolved can legitimately come back.
"""

from datetime import date, timedelta
import math
import re

MATCH_THRESHOLD = 0.45        # shown to the citizen as "similar complaint exists"
AUTO_FLAG_THRESHOLD = 0.75    # auto-flagged as duplicate on submission
PROXIMITY_RADIUS_M = 500.0
MAX_RESULTS = 5

_STOPWORDS = {
    "a", "an", "the", "is", "are", "was", "were", "at", "on", "in", "of", "to", "and",
    "or", "near", "by", "for", "with", "from", "has", "have", "been", "not", "it",
    "this", "that", "road", "main", "opposite", "behind", "next",
}


def haversine_m(lat1, lng1, lat2, lng2) -> float:
    """Great-circle distance in metres between two latitude/longitude points."""
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _tokens(text: str) -> set:
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {w for w in words if w not in _STOPWORDS and len(w) > 1}


def text_similarity(a: str, b: str) -> float:
    """Jaccard similarity of the meaningful words in two strings (0.0 - 1.0)."""
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def find_possible_duplicates(db, category, area, landmark, title, description,
                             lat, lng, days=14, exclude_code=None):
    """Return up to MAX_RESULTS open complaints that look like the new one.

    Each result is a dict with only non-personal fields (no citizen name/email).
    """
    since = (date.today() - timedelta(days=days)).isoformat()
    rows = db.execute(
        """
        SELECT complaint_code, title, description, status, area, landmark,
               latitude, longitude, complaint_date
        FROM complaints
        WHERE category = ? AND area = ?
          AND status IN ('Pending', 'In Progress')
          AND complaint_date >= ?
        """,
        (category, area, since),
    ).fetchall()

    new_text = f"{title} {description}"
    matches = []
    for r in rows:
        if exclude_code and r["complaint_code"] == exclude_code:
            continue
        landmark_sim = text_similarity(landmark, r["landmark"])
        body_sim = text_similarity(new_text, f"{r['title']} {r['description']}")
        dist = haversine_m(lat, lng, r["latitude"], r["longitude"])
        proximity = max(0.0, 1.0 - dist / PROXIMITY_RADIUS_M)
        score = 0.5 * landmark_sim + 0.3 * body_sim + 0.2 * proximity
        if score >= MATCH_THRESHOLD:
            matches.append({
                "id": r["complaint_code"],
                "title": r["title"],
                "status": r["status"],
                "area": r["area"],
                "landmark": r["landmark"],
                "date": r["complaint_date"],
                "score": round(score, 2),
            })

    matches.sort(key=lambda m: m["score"], reverse=True)
    return matches[:MAX_RESULTS]
