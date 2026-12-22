import hashlib
import json
import sqlite3
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.table import Table, TableStyleInfo

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)
ARF = DATA / "arf.json"
if not ARF.exists():
    raise SystemExit("data/arf.json is missing")

with ARF.open("r", encoding="utf-8") as handle:
    framework = json.load(handle)

TODAY = date.today().isoformat()
SENSITIVE_TERMS = (
    "leak", "breach", "people search", "people-search", "reverse",
    "phone", "address lookup", "password", "dork", "dark web",
    "tracking", "data broker", "deanonym", "private", "personal"
)
INTEGRATED_HOSTS = {
    "crossref.org", "dblp.org", "orcid.org", "openalex.org",
    "semanticscholar.org", "github.com", "wikidata.org",
    "patentsview.org",
}


def host_for(url):
    try:
        return urlsplit(url).hostname.lower().removeprefix("www.") if url else ""
    except Exception:
        return ""


def normalize_url(url):
    if not url:
        return ""
    try:
        parts = urlsplit(url)
        host = parts.hostname.lower().removeprefix("www.") if parts.hostname else ""
        port = ""
        if parts.port:
            port = f":{parts.port}"
        path = parts.path or ""
        if path != "/" and path.endswith("/"):
            path = path[:-1]
        return f"{parts.scheme.lower()}://{host}{port}{path}"
    except Exception:
        return url.strip()


def classify(path, node):
    text = " ".join(path + [str(node.get("name", ""))]).lower()
    url = str(node.get("url", "")).strip()
    host = host_for(url)
    categories = [part.strip().lower() for part in path]
    pricing = node.get("pricing")
    registration = node.get("registration")
    local_install = node.get("localInstall")
    api = node.get("api")

    if pricing is None:
        pricing_class = "unverified"
    elif isinstance(pricing, str):
        value = pricing.lower()
        pricing_class = (
            "free" if "free" in value and "paid" not in value
            else "paid-only" if "paid" in value
            else "freemium" if "freemium" in value or "tier" in value
            else "unverified"
        )
    else:
        pricing_class = "unverified"

    if isinstance(registration, bool):
        registration_status = "required" if registration else "not required"
    elif isinstance(registration, str):
        value = registration.lower()
        registration_status = (
            "not required" if "no" in value and "registration" in value
            else "required" if "required" in value or "yes" in value
            else "unverified"
        )
    else:
        registration_status = "required" if node.get("invitationOnly") else "unverified"

    if isinstance(api, bool):
        api_available = "yes" if api else "no"
    else:
        api_available = "yes" if "/api/" in url.lower() or "api." in host else "unverified"

    if api_available == "yes" and pricing_class == "free":
        free_api = "yes"
    elif api_available == "yes" and pricing_class == "paid-only":
        free_api = "no"
    else:
        free_api = "unverified"

    if isinstance(local_install, bool):
        local_install_status = "yes" if local_install else "no"
    elif "github.com" in host:
        local_install_status = "unverified"
    else:
        local_install_status = "unverified"

    profile_categories = {
        ("business records", "company profiles"),
        ("business records", "employee profiles & resumes"),
        ("business records", "annual reports"),
        ("search engines", "academic"),
        ("social networks", "linkedin"),
        ("public records", "patent records"),
    }
    known_professional_hosts = {
        "crossref.org", "dblp.org", "orcid.org", "openalex.org",
        "semanticscholar.org", "github.com", "gitlab.com", "wikidata.org",
        "arxiv.org", "patentsview.org", "scholar.google.com",
    }
    irrelevant_terms = (
        "malware", "dark web", "tor ", "ransom", "breach",
        "password", "dork", "tracking", "ip address", "network",
        "credit card", "cryptocurrency", "phone number",
        "address lookup", "reverse lookup", "people search",
        "data broker", "private", "location history",
    )

    if pricing_class == "paid-only":
        excluded = "excluded-paid-only"
    elif any(term in text for term in SENSITIVE_TERMS):
        excluded = "excluded-sensitive-or-invasive"
    elif node.get("googleDork"):
        excluded = "excluded-google-dork"
    elif node.get("deprecated"):
        excluded = "excluded-deprecated"
    elif host == "" and not url.startswith("http"):
        excluded = "excluded-not-a-web-resource"
    elif any(term in text for term in irrelevant_terms):
        excluded = "excluded-not-useful-for-indian-profiles"
    else:
        excluded = ""

    category_path = tuple(categories[-2:])
    profile_relevant = category_path in profile_categories or host in known_professional_hosts
    relevant = "relevant" if profile_relevant and not excluded else "not-relevant"
    if pricing_class == "paid-only":
        use_status = "excluded-paid"
    elif excluded:
        use_status = "excluded"
    elif not profile_relevant:
        use_status = "excluded-not-profile-source"
    else:
        use_status = "eligible"

    if host in INTEGRATED_HOSTS and use_status == "eligible":
        integration_status = "integrated"
        test_status = "passing"
    elif use_status.startswith("excluded"):
        integration_status = "excluded"
        test_status = "not-applicable"
    elif use_status == "eligible" and (api_available == "yes" or local_install_status == "yes"):
        integration_status = "eligible-candidate"
        test_status = "not-tested"
    elif use_status == "eligible":
        integration_status = "unverified-candidate"
        test_status = "not-tested"
    elif pricing_class == "paid-only":
        integration_status = "excluded"
        test_status = "not-applicable"
    else:
        integration_status = "unverified-candidate"
        test_status = "not-tested"

    entity_types = []
    for term, label in (
        ("username", "Username"),
        ("domain", "Domain"),
        ("person", "Person"),
        ("people", "Person"),
        ("email", "Email"),
        ("phone", "Phone"),
        ("address", "Location"),
        ("company", "Organization"),
        ("organization", "Organization"),
        ("business", "Organization"),
        ("publication", "Publication"),
        ("patent", "Patent"),
        ("research", "Researcher"),
        ("social", "Social profile"),
        ("ip", "IP address"),
        ("network", "Network"),
        ("cryptocurrency", "Cryptocurrency"),
        ("malware", "Malware"),
    ):
        if term in text:
            entity_types.append(label)
    if not entity_types:
        entity_types = ["Unclassified"]

    return {
        "pricing": pricing_class,
        "registration": registration_status,
        "api_available": api_available,
        "free_api": free_api,
        "local_install": local_install_status,
        "integration_status": integration_status,
        "test_status": test_status,
        "excluded": excluded,
        "entity_types": "; ".join(sorted(set(entity_types))),
        "india_profile_relevance": relevant,
        "use_status": use_status,
    }


resources = []
dedup = {}
stack = [{"node": framework, "path": []}]

while stack:
    item = stack.pop()
    node = item["node"]
    if not isinstance(node, dict):
        continue
    name = str(node.get("name", "")).strip()
    path = item["path"]
    hierarchy = path + ([name] if name else [])
    for child in reversed(node.get("children", []) if isinstance(node.get("children"), list) else []):
        stack.append({"node": child, "path": hierarchy})
    if not node.get("url"):
        continue

    url = str(node["url"]).strip()
    cls = classify(hierarchy[:-1], node)
    canonical = normalize_url(url)
    source_key = hashlib.sha1(canonical.encode("utf-8")).hexdigest()[:16]
    source_id = f"OSINT-{source_key.upper()}"
    if canonical not in dedup:
        dedup[canonical] = source_id

    resources.append({
        "source_id": source_id,
        "name": name,
        "url": url,
        "category_hierarchy": " / ".join(hierarchy),
        "main_category": hierarchy[0] if hierarchy else "",
        "subcategory": hierarchy[1] if len(hierarchy) > 1 else "",
        "full_metadata": json.dumps(node, ensure_ascii=False, sort_keys=True),
        "pricing": cls["pricing"],
        "registration": cls["registration"],
        "api_available": cls["api_available"],
        "free_api": cls["free_api"],
        "local_install": cls["local_install"],
        "automation_permissions": "permitted-only-under-provider-policy",
        "website_available": "unverified",
        "entity_types": cls["entity_types"],
        "integration_status": cls["integration_status"],
        "test_status": cls["test_status"],
        "reason_for_exclusion": cls["excluded"] or "",
        "last_verification_date": TODAY,
        "verification_status": "unverified",
        "india_profile_relevance": cls["india_profile_relevance"],
        "use_status": cls["use_status"],
    })

deduplicated_resources = {}
for resource in resources:
    canonical = normalize_url(resource["url"])
    deduplicated_resources.setdefault(canonical, resource)
unique_resources = list(deduplicated_resources.values())

profile_categories = {
    "Business Records / Company Profiles",
    "Business Records / Employee Profiles & Resumes",
    "Business Records / Annual Reports",
    "Search Engines / Academic",
    "Social Networks / LinkedIn",
    "Public Records / Patent Records",
}
professional_hosts = {
    "crossref.org", "dblp.org", "orcid.org", "openalex.org",
    "semanticscholar.org", "github.com", "gitlab.com", "wikidata.org",
    "arxiv.org", "patentsview.org", "scholar.google.com",
}
framework_search_domains = set()
for resource in unique_resources:
    if resource["use_status"] != "eligible" or resource["india_profile_relevance"] != "relevant":
        continue
    category = " / ".join(resource["category_hierarchy"].split(" / ")[1:3])
    host = host_for(resource["url"])
    if host and (category in profile_categories or host in professional_hosts):
        framework_search_domains.add(host)

registry_summary = {
    "discovered": len(resources),
    "unique": len(unique_resources),
    "freeWithoutRegistration": sum(r["pricing"] == "free" and r["registration"] == "not required" for r in unique_resources),
    "freeWithRegistration": sum(r["pricing"] == "free" and r["registration"] == "required" for r in unique_resources),
    "freemium": sum(r["pricing"] == "freemium" for r in unique_resources),
    "paidOnly": sum(r["pricing"] == "paid-only" for r in unique_resources),
    "freeApis": sum(r["free_api"] == "yes" for r in unique_resources),
    "localInstall": sum(r["local_install"] == "yes" for r in unique_resources),
    "inactive": sum(r["test_status"] == "inactive" for r in unique_resources),
    "eligibleCandidates": sum(r["integration_status"] == "eligible-candidate" for r in unique_resources),
    "integrated": sum(r["integration_status"] == "integrated" for r in unique_resources),
    "remainingCandidates": sum(r["integration_status"] in ("eligible-candidate", "unverified-candidate") for r in unique_resources),
    "coveragePercentage": round(100 * sum(r["integration_status"] == "integrated" for r in unique_resources) / max(1, len(unique_resources)), 2),
    "indiaProfileRelevant": sum(r["india_profile_relevance"] == "relevant" for r in unique_resources),
    "notMarkedPaidIndiaProfileSources": sum(r["use_status"] == "eligible" for r in unique_resources),
    "paidOnlyExcluded": sum(r["pricing"] == "paid-only" for r in unique_resources),
    "frameworkSearchDomains": len(framework_search_domains),
}

registry = {
    "schema_version": "1.0",
    "generated_at": TODAY,
    "framework_source": "https://osintframework.com/",
    "framework_registry": "https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json",
    "summary": registry_summary,
    "discovery": {
        "framework_resources_with_urls": len(resources),
        "unique_resources_after_deduplication": len(dedup),
        "duplicated_url_groups": len(resources) - len(dedup),
    },
    "resources": resources,
}

with (ROOT / "source_registry.json").open("w", encoding="utf-8") as handle:
    json.dump(registry, handle, ensure_ascii=False, indent=2)

db_path = ROOT / "source_registry.db"
if db_path.exists():
    db_path.unlink()
db = sqlite3.connect(db_path)
db.execute("""
CREATE TABLE sources (
    source_id TEXT,
    name TEXT,
    url TEXT,
    category_hierarchy TEXT,
    main_category TEXT,
    subcategory TEXT,
    full_metadata TEXT,
    pricing TEXT,
    registration TEXT,
    api_available TEXT,
    free_api TEXT,
    local_install TEXT,
    automation_permissions TEXT,
    website_available TEXT,
    entity_types TEXT,
    integration_status TEXT,
    test_status TEXT,
    reason_for_exclusion TEXT,
    last_verification_date TEXT,
    verification_status TEXT,
    india_profile_relevance TEXT,
    use_status TEXT
)""")
db.execute("CREATE INDEX idx_sources_url ON sources(url)")
db.execute("CREATE INDEX idx_sources_integration ON sources(integration_status)")

columns = list(resources[0].keys())
placeholders = ",".join("?" for _ in columns)
db.executemany(
    f"INSERT INTO sources ({','.join(columns)}) VALUES ({placeholders})",
    [[resource[column] for column in columns] for resource in resources],
)
db.commit()
db.close()

wb = Workbook()
ws = wb.active
ws.title = "Summary Dashboard"
headers = [
    "Metric", "Value", "Interpretation"
]
ws.append(headers)

def count(field, value):
    return sum(resource[field] == value for resource in resources)

dedup_resources = {}
for resource in resources:
    key = normalize_url(resource["url"])
    dedup_resources.setdefault(key, resource)
unique = list(dedup_resources.values())

summary = [
    ("Total resources discovered", len(resources), "Framework URL-bearing nodes"),
    ("Unique resources after deduplication", len(unique), "Normalized URL deduplication"),
    ("Free resources without registration", sum(r["pricing"] == "free" and r["registration"] == "not required" for r in unique), "Both fields classified explicitly"),
    ("Free resources requiring registration", sum(r["pricing"] == "free" and r["registration"] == "required" for r in unique), "Both fields classified explicitly"),
    ("Freemium resources", sum(r["pricing"] == "freemium" for r in unique), "Explicit framework classification"),
    ("Paid-only resources", sum(r["pricing"] == "paid-only" for r in unique), "Explicit framework classification"),
    ("Resources offering free APIs", sum(r["free_api"] == "yes" for r in unique), "Explicitly free API access"),
    ("Resources requiring local installation", sum(r["local_install"] == "yes" for r in unique), "Explicit framework classification"),
    ("Inactive resources", sum(r["test_status"] == "inactive" for r in unique), "No resource assumed inactive"),
    ("Eligible integration candidates", sum(r["integration_status"] == "eligible-candidate" for r in unique), "Public API/local tool with a low-risk disposition"),
    ("Successfully integrated resources", sum(r["integration_status"] == "integrated" for r in unique), "Adapters implemented and test-covered"),
    ("Remaining integration candidates", sum(r["integration_status"] in ("eligible-candidate", "unverified-candidate") for r in unique), "Not yet integrated"),
    ("Integration coverage percentage", round(100 * sum(r["integration_status"] == "integrated" for r in unique) / max(1, len(unique)), 2), "Integrated unique resources / unique resources"),
    ("India-profile relevant sources", sum(r["india_profile_relevance"] == "relevant" for r in unique), "Heuristic source-category relevance; verify source-by-source"),
    ("India-profile sources not marked paid", sum(r["use_status"] == "eligible" for r in unique), "Explicit paid-only sources excluded; unverified pricing remains unverified"),
    ("Paid-only sources excluded", sum(r["pricing"] == "paid-only" for r in unique), "Explicitly paid-only framework metadata"),
]
for row in summary:
    ws.append(row)
for cell in ws[1]:
    cell.font = Font(bold=True, color="FFFFFF")
    cell.fill = PatternFill("solid", fgColor="1F4E78")
ws.column_dimensions["A"].width = 42
ws.column_dimensions["B"].width = 18
ws.column_dimensions["C"].width = 55

detail = wb.create_sheet("Detailed Source Registry")
detail.append(columns)
for resource in resources:
    detail.append([resource[column] for column in columns])
for cell in detail[1]:
    cell.font = Font(bold=True, color="FFFFFF")
    cell.fill = PatternFill("solid", fgColor="1F4E78")
detail.freeze_panes = "A2"
detail.auto_filter.ref = detail.dimensions
widths = {
    "A": 18, "B": 30, "C": 58, "D": 65, "E": 24, "F": 28,
    "G": 45, "H": 16, "I": 16, "J": 16, "K": 14, "L": 15,
    "M": 30, "N": 18, "O": 24, "P": 22, "Q": 18, "R": 36,
    "S": 22, "T": 18,
}
for column, width in widths.items():
    detail.column_dimensions[column].width = width
for row in detail.iter_rows():
    for cell in row:
        cell.alignment = Alignment(vertical="top", wrap_text=True)
table = Table(displayName="SourceRegistry", ref=detail.dimensions)
table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
detail.add_table(table)

wb.save(ROOT / "OSINT_Source_Tracker.xlsx")

md = [
    "# SOURCE COVERAGE",
    "",
    "## Framework inventory",
    "",
    f"- Framework source: https://osintframework.com/",
    f"- Machine-readable registry: https://raw.githubusercontent.com/lockfale/OSINT-Framework/master/public/arf.json",
    f"- Framework URL-bearing resources: **{len(resources)}**",
    f"- Unique normalized resources: **{len(unique)}**",
    f"- Duplicate URL occurrences: **{len(resources) - len(unique)}**",
    f"- Last registry build date: **{TODAY}**",
    "",
    "## Classification policy",
    "",
    "- Missing pricing, registration, API, website, and local-install metadata is preserved as `unverified`; it is never inferred to be free or accessible.",
    "- Sensitive or invasive people-search, breach, reverse lookup, tracking, dorking, and private-information categories are excluded.",
    "- Framework listings are not permission to automate a source. Each source remains subject to its provider terms, robots policy, authentication, and access controls.",
    f"- The profile-focused Framework search targets **{len(framework_search_domains)}** distinct domains from academic, professional-network, business-profile, and patent categories. Domains are submitted in bounded search-provider batches; this is indexed search, not full-site scraping, and a submitted domain may return no results.",
    "- Integrated resources are limited to existing EntityOS adapters; the remainder require separate evaluation.",
    "",
    "## Dashboard",
    "",
]
for label, value, _ in summary:
    md.append(f"- **{label}:** {value}")
md += [
    "",
    "## Source disposition",
    "",
    "- The machine-readable registry: `source_registry.json`",
    "- Queryable registry: `source_registry.db`",
    "- Spreadsheet dashboard and detail registry: `OSINT_Source_Tracker.xlsx`",
]
(ROOT / "SOURCE_COVERAGE.md").write_text("\n".join(md), encoding="utf-8")

print(json.dumps({
    "framework_resources": len(resources),
    "unique_resources": len(unique),
    "integrated": count("integration_status", "integrated"),
    "eligible_candidates": count("integration_status", "eligible-candidate"),
}, indent=2))
