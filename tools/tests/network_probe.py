"""Opt-in live transport probe. Does not load credentials or submit translation jobs."""
from concurrent.futures import ThreadPoolExecutor
import json
import requests

URLS = {
    "arxiv": "https://export.arxiv.org/api/query?id_list=2303.04137",
    "arxiv_fallback": "https://arxiv.org/api/query?id_list=2303.04137",
    "openalex": "https://api.openalex.org/works?search=Diffusion%20Policy&per-page=1",
    "s2": "https://api.semanticscholar.org/graph/v1/paper/arXiv:2303.04137?fields=title",
    "google_scholar": "https://scholar.google.com/scholar?q=Diffusion+Policy",
    "web": "https://www.bing.com/search?format=rss&q=Diffusion+Policy",
    "crossref": "https://api.crossref.org/works?query.title=Diffusion%20Policy&rows=1",
    "pdf2zh": "http://localhost:8890/health",
}


def check(pair):
    name, url = pair
    try:
        response = requests.get(url, timeout=25)
        text = response.text
        marker = {
            "arxiv": "<entry>", "arxiv_fallback": "<entry>", "openalex": '"results"',
            "s2": '"title"', "google_scholar": "gs_rt", "web": "<item>",
            "crossref": '"message"', "pdf2zh": '"ok"',
        }[name]
        return {"source": name, "status": response.status_code, "bytes": len(response.content),
                "has_results": response.ok and marker in text,
                "blocked": "captcha" in text.lower() or "anomaly.js" in text.lower()}
    except Exception as error:
        return {"source": name, "error": str(error)}


if __name__ == "__main__":
    with ThreadPoolExecutor(8) as pool:
        print(json.dumps(list(pool.map(check, URLS.items())), ensure_ascii=False, indent=2))
