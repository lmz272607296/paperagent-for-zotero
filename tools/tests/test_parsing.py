import xml.etree.ElementTree as ET

from paper_agent.clients.arxiv import html_to_text, parse_entry, parse_feed
from paper_agent.clients.llm import extract_json
from paper_agent.clients.scholar import paper_from_openalex, paper_from_s2, title_similar
from paper_agent.clients.zotero import extract_arxiv_id, paper_from_zotero_item

ATOM_FIXTURE = """<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2303.04137v4</id>
    <published>2023-03-07T18:59:57Z</published>
    <title>Diffusion Policy: Visuomotor Policy Learning via Action Diffusion</title>
    <summary>  This paper introduces a new method that represents a robot's
    visuomotor policy as a conditional denoising diffusion process.  </summary>
    <author><name>Cheng Chi</name></author>
    <author><name>Zhenjia Xu</name></author>
    <link href="http://arxiv.org/abs/2303.04137v4" rel="alternate" type="text/html"/>
    <arxiv:comment>CoRL 2023</arxiv:comment>
    <category term="cs.RO"/>
    <category term="cs.LG"/>
  </entry>
</feed>"""

ZOTERO_ITEM = {
    "key": "ABCD1234",
    "data": {
        "itemType": "conferencePaper",
        "title": "Diffusion Policy",
        "creators": [
            {"creatorType": "author", "firstName": "Cheng", "lastName": "Chi"},
            {"creatorType": "editor", "firstName": "Someone", "lastName": "Else"},
        ],
        "date": "2023-07-01",
        "proceedingsTitle": "CoRL",
        "DOI": "10.48550/arXiv.2303.04137",
        "url": "https://arxiv.org/abs/2303.04137",
        "abstractNote": "abstract here",
        "tags": [{"tag": "robotics"}],
        "collections": ["COLL1"],
    },
}


def test_parse_feed():
    papers = parse_feed(ATOM_FIXTURE)
    assert len(papers) == 1
    p = papers[0]
    assert p.arxiv_id == "2303.04137"
    assert p.year == 2023
    assert p.title.startswith("Diffusion Policy")
    assert "conditional denoising diffusion process" in p.abstract
    assert p.authors == ["Cheng Chi", "Zhenjia Xu"]
    assert p.venue == "CoRL 2023"
    assert "cs.RO" in p.tags
    assert p.key == "arxiv:2303.04137"


def test_parse_entry_single():
    root = ET.fromstring(ATOM_FIXTURE)
    entry = root.findall("{http://www.w3.org/2005/Atom}entry")[0]
    p = parse_entry(entry)
    assert p.arxiv_id == "2303.04137"
    assert p.url == "https://arxiv.org/abs/2303.04137"


def test_extract_arxiv_id_variants():
    assert extract_arxiv_id("arXiv:2303.04137") == "2303.04137"
    assert extract_arxiv_id("", "https://arxiv.org/abs/2303.04137v4") == "2303.04137"
    assert extract_arxiv_id("10.48550/arXiv.2303.04137") == "2303.04137"
    assert extract_arxiv_id("", "", "", "see also cs.CV/0301001") == "cs.CV/0301001"
    assert extract_arxiv_id("no id here") == ""


def test_paper_from_zotero_item():
    p = paper_from_zotero_item(ZOTERO_ITEM)
    assert p.key == "ABCD1234"
    assert p.year == 2023
    assert p.venue == "CoRL"
    assert p.arxiv_id == "2303.04137"
    assert p.authors == ["Cheng Chi"]
    assert p.tags == ["robotics"]
    assert p.collections == ["COLL1"]


def test_extract_json_fenced_and_noisy():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('好的, 结果如下: {"a": {"b": 2}} 以上。') == {"a": {"b": 2}}
    try:
        extract_json("no json at all")
        assert False, "should raise"
    except Exception:
        pass


def test_paper_from_s2():
    p = paper_from_s2({
        "paperId": "abc123",
        "title": "Some Paper",
        "year": 2024,
        "venue": "ICRA",
        "authors": [{"name": "A"}, {"name": "B"}],
        "externalIds": {"ArXiv": "2401.00001", "DOI": "10.1/x"},
        "citationCount": 42,
        "abstract": "abs",
    })
    assert p.key == "abc123"
    assert p.arxiv_id == "2401.00001"
    assert p.citation_count == 42
    assert p.venue == "ICRA"


def test_paper_from_openalex():
    p = paper_from_openalex({
        "id": "https://openalex.org/W123",
        "display_name": "OA Paper",
        "publication_year": 2022,
        "doi": "https://doi.org/10.2/y",
        "primary_location": {"source": {"display_name": "RSS"}, "landing_page_url": "https://arxiv.org/abs/2201.00002v3"},
        "authorships": [{"author": {"display_name": "C"}}],
        "cited_by_count": 7,
        "abstract_inverted_index": {"hello": [0], "world": [1]},
    })
    assert p.key == "W123"
    assert p.arxiv_id == "2201.00002"
    assert p.abstract == "hello world"
    assert p.venue == "RSS"


def test_title_similar():
    assert title_similar("Diffusion Policy", "diffusion policy!") == 1.0
    assert title_similar("Diffusion Policy", "Something Else") < 0.5


def test_html_to_text():
    text = html_to_text("<html><head><style>x{}</style><script>bad()</script></head><body><p>Hello <b>world</b></p></body></html>")
    assert "Hello" in text and "world" in text
    assert "bad()" not in text
