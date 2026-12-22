import json

from aiplc_api.export_openapi import render


def test_render_is_deterministic_and_documents_errors() -> None:
    first, second = render(), render()
    assert first == second
    document = json.loads(first)
    assert document["info"]["title"] == "Zoralogic API"
    assert "ErrorResponse" in document["components"]["schemas"]


def test_spec_messages_only_stream_after_a_successful_handshake() -> None:
    document = json.loads(render())
    responses = document["paths"]["/v1/projects/{project_id}/spec/messages"]["post"]["responses"]
    for status in ("401", "403", "404", "409", "422", "429", "default"):
        assert responses[status]["content"] == {
            "application/json": {"schema": {"$ref": "#/components/schemas/ErrorResponse"}}
        }
    assert set(responses["200"]["content"]) == {"text/event-stream"}
    stream = responses["200"]["content"]["text/event-stream"]
    assert stream["schema"]["type"] == "string"
    data = stream["itemSchema"]["properties"]["data"]
    assert data["contentMediaType"] == "application/json"
    assert data["contentSchema"] == {"$ref": "#/components/schemas/Event"}
