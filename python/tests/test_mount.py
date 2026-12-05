"""`pip install urban-bpmn` puis `mount(app, chemin)` :
le JS, les types et la description des exports sont servis à ce chemin."""

import json
from pathlib import Path

from starlette.applications import Starlette
from starlette.testclient import TestClient

import urban_bpmn

REPO = Path(__file__).resolve().parents[2]


def test_mount_serves_the_component():
    app = Starlette()
    urban_bpmn.mount(app, "/api/bpmn")

    client = TestClient(app)

    response = client.get("/api/bpmn/urban-bpmn.js")
    assert response.status_code == 200
    assert "urban-bpmn" in response.text

    types = client.get("/api/bpmn/types/contract/types.d.ts")
    assert types.status_code == 200
    assert "Delegates" in types.text

    export_types = client.get("/api/bpmn/types/export/types.d.ts")
    assert export_types.status_code == 200
    assert "ExportCapabilities" in export_types.text

    capabilities = client.get("/api/bpmn/export-capabilities.json")
    assert capabilities.status_code == 200
    assert capabilities.json()["standard"] == "1"


def test_export_capabilities_match_the_component():
    """Le fichier du paquet est identique à ce que rend getExportCapabilities() :
    les formats déclarés dans le composant, son nom et sa version."""
    shipped = json.loads((urban_bpmn.STATIC_DIR / "export-capabilities.json").read_text())

    declared = json.loads((REPO / "src/export/capabilities.json").read_text())
    package = json.loads((REPO / "package.json").read_text())

    assert shipped == {
        "standard": declared["standard"],
        "component": {"name": package["name"], "version": package["version"]},
        "formats": declared["formats"],
    }

    formats = {f["id"] for f in shipped["formats"]}
    assert {"svg", "png", "bpmn"} <= formats
    assert shipped["component"]["version"] == urban_bpmn.__version__


def test_version_is_pinnable():
    assert urban_bpmn.__version__
