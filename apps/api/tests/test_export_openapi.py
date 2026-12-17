import json

from aiplc_api.export_openapi import render


def test_render_is_deterministic_and_documents_errors() -> None:
    first, second = render(), render()
    assert first == second
    document = json.loads(first)
    assert document["info"]["title"] == "Zoralogic API"
    assert "ErrorResponse" in document["components"]["schemas"]
