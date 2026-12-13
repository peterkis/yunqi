//! Public birth responses at fixed instants from the pinned TypeScript term fixtures.
use serde_json::{json, Value};
use yunqi_core::dispatch;

const DAHAN_2024: i64 = 1_705_759_642_000;
const DAHAN_1900: i64 = -2_207_305_655_000;

fn post(operation: &str, body: Value, now: i64) -> Value {
    let path = format!("/api/v1/yunqi/learning/{operation}");
    let mut reply = dispatch("POST", &path, &body, now);
    assert_eq!(reply.headers, json!({"cache-control":"no-store"}));
    assert_eq!(reply.status, 200, "{operation} at {now}: {}", reply.body);
    reply.body["data"].take()
}

#[test]
fn preview_shows_the_whole_dahan_day_but_only_elapsed_annual_labels() {
    let request = json!({"calendar":"solar","year":2024,"month":1,"day":20});
    for delta in [-1, 0, 1] {
        let preview = post("birth-date-preview", request.clone(), DAHAN_2024 + delta);
        let date = &preview["matches"][0];
        let labels = if delta < 0 {
            json!(["癸卯年 · 火运不及"])
        } else {
            json!(["癸卯年 · 火运不及", "甲辰年 · 土运太过"])
        };
        assert_eq!(date["annualLabels"], labels);
        let events = date["boundaries"].as_array().unwrap();
        assert_eq!(events.len(), 3);
        for (event, label) in events
            .iter()
            .zip(["大寒交运气年", "交气 · 初之气", "交运 · 初运"])
        {
            assert_eq!(event["label"], label);
            assert_eq!(event["at"]["epochMilliseconds"], DAHAN_2024);
            assert_eq!(event["at"]["localTime"], "2024-01-20T22:07:22+08:00");
        }
    }
}

#[test]
fn year_candidates_keep_annual_facts_and_the_first_three_comparisons_in_order() {
    let year = post("birth-year-comparison", json!({"year":2024}), DAHAN_2024);
    let day = post(
        "birth-comparison",
        json!({"birthDate":"2024-01-20"}),
        DAHAN_2024,
    );
    assert_eq!(year["current"], day["current"]);
    assert_eq!(year["candidates"].as_array().unwrap().len(), 2);
    assert_eq!(
        year["candidates"][0]["until"]["epochMilliseconds"],
        DAHAN_2024
    );
    assert_eq!(
        year["candidates"][1]["until"]["epochMilliseconds"],
        DAHAN_2024 + 1
    );
    for (i, ganzhi) in ["癸卯", "甲辰"].iter().enumerate() {
        let candidate = &year["candidates"][i];
        let full = &day["candidates"][i];
        let facts = &full["learning"]["facts"];
        assert_eq!(candidate["ganzhi"], *ganzhi);
        assert_eq!(candidate["year"], facts["year"]);
        assert_eq!(candidate["suiYun"], facts["suiYun"]);
        assert_eq!(candidate["sitian"], facts["sixQi"]["sitian"]);
        assert_eq!(candidate["zaiquan"], facts["sixQi"]["zaiquan"]);
        assert_eq!(
            candidate["annualPassages"],
            full["learning"]["annualPassages"]
        );
        assert_eq!(
            candidate["comparisons"].as_array().unwrap(),
            &full["comparisons"].as_array().unwrap()[..3]
        );
    }
}

#[test]
fn movement_boundary_splits_the_day_at_its_first_eligible_millisecond() {
    // Spring equinox plus 13 fixed Beijing days, within the second qi.
    let boundary = 1_712_027_185_000;
    let preview = post(
        "birth-date-preview",
        json!({"calendar":"solar","year":2024,"month":4,"day":2}),
        boundary - 1,
    );
    let events = &preview["matches"][0]["boundaries"];
    assert_eq!(events.as_array().unwrap().len(), 1);
    assert_eq!(events[0]["label"], "交运 · 二运");
    assert_eq!(events[0]["at"]["localTime"], "2024-04-02T11:06:25+08:00");
    let birth = json!({"birthDate":"2024-04-02"});
    let before = post("birth-comparison", birth.clone(), boundary - 1);
    assert_eq!(before["ambiguous"], false);
    let after = post("birth-comparison", birth, boundary);
    let candidates = after["candidates"].as_array().unwrap();
    assert_eq!(candidates.len(), 2);
    assert_eq!(candidates[0]["until"], events[0]["at"]);
    assert_eq!(candidates[1]["from"], events[0]["at"]);
    assert_eq!(candidates[1]["until"]["epochMilliseconds"], boundary + 1);
    for (i, candidate) in candidates.iter().enumerate() {
        assert_eq!(candidate["learning"]["currentMovement"]["index"], i + 1);
        assert_eq!(candidate["learning"]["facts"]["currentStep"]["index"], 2);
    }
}

#[test]
fn lower_bound_distinguishes_a_future_instant_from_a_clipped_date() {
    let request = json!({"calendar":"solar","year":1900,"month":1,"day":20});
    let error = dispatch(
        "POST",
        "/api/v1/yunqi/learning/birth-date-preview",
        &request,
        DAHAN_1900 - 1,
    );
    assert_eq!(error.status, 400);
    assert_eq!(error.headers, json!({"cache-control":"no-store"}));
    assert_eq!(
        error.body,
        json!({"code":"INVALID_ARGUMENT","message":"请求时点无效","details":{}})
    );
    let preview = post("birth-date-preview", request, DAHAN_1900);
    assert_eq!(
        preview["matches"][0]["annualLabels"],
        json!(["庚子年 · 金运太过"])
    );
    let year = post("birth-year-comparison", json!({"year":1900}), DAHAN_1900);
    assert_eq!(year["candidates"].as_array().unwrap().len(), 1);
    assert_eq!(
        year["candidates"][0]["from"]["epochMilliseconds"],
        DAHAN_1900
    );
}

#[test]
fn lunar_matches_keep_leap_status_and_can_belong_to_different_years() {
    let leap = post(
        "birth-date-preview",
        json!({"calendar":"lunar","year":2023,"month":2,"day":1}),
        DAHAN_2024,
    );
    assert_eq!(
        leap["matches"],
        json!([
            {"birthDate":"2023-02-20","lunarLabel":"二月初一","leap":false,
             "annualLabels":["癸卯年 · 火运不及"],"boundaries":[]},
            {"birthDate":"2023-03-22","lunarLabel":"闰二月初一","leap":true,
             "annualLabels":["癸卯年 · 火运不及"],"boundaries":[]}
        ])
    );
    let repeated = post(
        "birth-date-preview",
        json!({"calendar":"lunar","year":1980,"month":11,"day":14}),
        DAHAN_2024,
    );
    assert_eq!(
        repeated["matches"][0]["annualLabels"],
        json!(["己未年 · 土运不及"])
    );
    assert_eq!(
        repeated["matches"][1]["annualLabels"],
        json!(["庚申年 · 金运太过"])
    );
}
