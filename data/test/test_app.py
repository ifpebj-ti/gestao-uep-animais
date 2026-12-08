"""
Testes unitarios do servico de dados (Flask).
Rodar com: pytest data/test
"""
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))

from app import app  # noqa: E402


def test_health_retorna_status_ok():
    client = app.test_client()
    response = client.get("/health")

    assert response.status_code == 200
    body = response.get_json()
    assert body["status"] == "ok"
    assert body["service"] == "gestao-uep-data"


def _rodar_como_programa(monkeypatch, porta=None):
    """Roda o app.py como "python scripts/app.py", sem subir o servidor."""
    import runpy

    import flask

    chamadas = []
    monkeypatch.setattr(flask.Flask, "run", lambda self, **kw: chamadas.append(kw))
    if porta is None:
        monkeypatch.delenv("DATA_SERVICE_PORT", raising=False)
    else:
        monkeypatch.setenv("DATA_SERVICE_PORT", porta)
    caminho = os.path.join(os.path.dirname(__file__), "..", "scripts", "app.py")
    runpy.run_path(caminho, run_name="__main__")
    return chamadas


def test_sobe_na_porta_5000_por_padrao(monkeypatch):
    assert _rodar_como_programa(monkeypatch) == [{"host": "0.0.0.0", "port": 5000}]


def test_sobe_na_porta_de_DATA_SERVICE_PORT(monkeypatch):
    assert _rodar_como_programa(monkeypatch, "5100") == [{"host": "0.0.0.0", "port": 5100}]
