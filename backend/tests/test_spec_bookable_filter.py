"""Scenarios for the bookable slots filter in the Slot booking availability requirement."""

import pytest
from conftest import ANNA, ASSIST, BORIS, TEACHER, VERA

DAY = "/api/windows?from=2026-12-03&to=2026-12-03"
THU = ("2026-12-03T14:00:00Z", "2026-12-03T15:00:00Z")


def _windows(api, user=ANNA, *, query=""):
    response = api.call("GET", DAY + query, user)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def occupied_window(api):
    window = api.window(*THU)
    assert api.book(BORIS, window["slots"][0]["id"]).status_code == 201
    assert api.book(VERA, window["slots"][2]["id"]).status_code == 201
    return window


def test_windows__bookable_filter__partially_occupied_window(api, occupied_window):
    [window] = _windows(api, query="&onlyBookable=true")
    assert window["id"] == occupied_window["id"]
    assert [s["id"] for s in window["slots"]] == [occupied_window["slots"][i]["id"] for i in (1, 3)]
    assert all(s["bookable"] and s["blockReason"] is None for s in window["slots"])


def test_windows__bookable_filter__omitted_and_false_return_all_slots(api, occupied_window):
    windows = _windows(api)
    assert _windows(api, query="&onlyBookable=false") == windows
    [window] = windows
    assert window["id"] == occupied_window["id"]
    assert [s["id"] for s in window["slots"]] == [s["id"] for s in occupied_window["slots"]]
    assert [(s["bookable"], s["blockReason"]) for s in window["slots"]] == [
        (False, "SLOT_TAKEN"),
        (True, None),
        (False, "SLOT_TAKEN"),
        (True, None),
    ]


def test_windows__bookable_filter__free_slot_after_threshold(api):
    created = api.window(*THU)
    api.at("2026-12-03T12:00:01Z")
    [unfiltered] = _windows(api)
    first = unfiltered["slots"][0]
    assert (first["taken"], first["bookable"], first["blockReason"]) == (False, False, "TOO_LATE")

    [filtered] = _windows(api, query="&onlyBookable=true")
    assert filtered["id"] == created["id"]
    assert filtered["slots"] == unfiltered["slots"][1:]


def test_windows__bookable_filter__no_shows_leave_an_empty_open_window(api):
    api.past_no_shows(ANNA, ["hw-1", "hw-2"])
    api.window(*THU)
    [unfiltered] = _windows(api)
    assert unfiltered["status"] == "open"
    assert [(s["taken"], s["bookable"], s["blockReason"]) for s in unfiltered["slots"]] == [
        (False, False, "NO_SHOW_LIMIT")
    ] * 4
    assert _windows(api, query="&onlyBookable=true") == [{**unfiltered, "slots": []}]


def test_windows__bookable_filter__invalid_boolean(api):
    response = api.call("GET", DAY + "&onlyBookable=invalid", ANNA)
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "VALIDATION_ERROR"


@pytest.mark.parametrize("role_user", [TEACHER, ASSIST], ids=["teacher", "assistant"])
def test_windows__bookable_filter__staff_receives_all_slots(api, occupied_window, role_user):
    windows = _windows(api, role_user)
    [window] = windows
    assert window["id"] == occupied_window["id"]
    assert [s["id"] for s in window["slots"]] == [s["id"] for s in occupied_window["slots"]]
    assert _windows(api, role_user, query="&onlyBookable=true") == windows
