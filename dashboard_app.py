from __future__ import annotations

import copy
import json
import math
import re
import statistics
from html import escape
from pathlib import Path
from typing import Dict, List, Tuple
import shutil
import tempfile

import numpy as np
import pandas as pd
import folium
import plotly.graph_objects as go
import streamlit as st
import streamlit.components.v1 as components
import matplotlib as mpl
import matplotlib.pyplot as plt
import matplotlib.patheffects as pe
from matplotlib import font_manager
from shapely.geometry import mapping, shape
from shapely.ops import unary_union


# =========================
# Design System (공공·지자체 대시보드용: 차분한 블루·그레이 톤)
# =========================
COLORS = {
    "page_bg": "#F0F3F8",
    "panel_bg": "#FFFFFF",
    "sidebar_bg": "#FAFBFD",
    "border": "#D8DEE8",
    "border_soft": "#E8ECF2",
    "text_main": "#152238",
    "text_sub": "#5A6578",
    "accent": "#1B4F72",
    "accent_soft": "#E8F0F8",
    "best": "#0F766E",
    "worst": "#C53030",
    "chip_bg": "#E2E8F0",
    "chip_text": "#334155",
}

RAMP = ["#0F766E", "#2DD4BF", "#FBBF24", "#FB923C", "#DC2626"]

# Plotly·Folium 히트맵 동일 세로 영역(아래 구간별 바·여백 정렬)
HEATMAP_MAP_VIEW_HEIGHT_PX = 760
# 지도 블록 바로 아래 «구간별 해석» 베이스 여백(px). 실제 카드 margin-top 은 아래 PULL 을 뺀 값.
HEATMAP_LEGEND_MARGIN_TOP_PX = 0
# 범례를 지도 방향으로 당김(px). 범례 div 에 margin-top: (MARGIN_TOP - PULLUP) 적용 — 값을 올리면 간격이 줄어듦.
HEATMAP_LEGEND_AFTER_MAP_PULLUP_PX = 30
# st.html 에 <style> 만 넣으면 이벤트 컨테이너로 가 전역 스타일이 안 먹을 수 있어, 더미 노드를 붙여 메인 DOM 으로 보냄.
_HEATMAP_STYLE_ANCHOR = '<span aria-hidden="true" style="display:none">&#8203;</span>'

# Folium 전용: 코로플레스 채우기만 살짝 투명하게 해 베이스맵이 비치게 함 (Plotly는 불변)
FOLIUM_DISTRICT_FILL_OPACITY = 0.74

# 사이드바 «기준 마커 동명» text_input 의 session_state 키(성공 알림 옆 ✕ 로 비움)
MARKER_DONG_INPUT_KEY = "heatmap_marker_dong_input"


def clear_heatmap_marker_dong() -> None:
    """기준 마커 입력란을 비웁니다."""
    st.session_state[MARKER_DONG_INPUT_KEY] = ""


FONT_FAMILY = "'Noto Sans KR', 'Noto Sans CJK KR', 'Malgun Gothic', sans-serif"

# 산점도: 사이드바 가중치·선택 항목 반영(SCATTER_USE_WEIGHTS). 폴백 모드만 SCATTER_Z_DDOF.
SCATTER_USE_WEIGHTS = True
SCATTER_Z_DDOF = 1

COL_DISTRICT = "\uc790\uce58\uad6c"
COL_DISTRICT_NAME = "\uc790\uce58\uad6c\uba85"
COL_TOTAL_MONTHLY = "\ucd1d\uc6d4\ubd80\ub2f4"
COL_POPULATION = "\uc778\uad6c"
COL_WELFARE = "\ubcf5\uc9c0\uc9c0\uc218"
COL_TOPIC = "\uc8fc\uc81c\ubd84\ub958"
COL_CULTURE_TOTAL = "\ucd1d\ubb38\ud654\uc9c0\ud45c"


def configure_matplotlib_korean_font() -> None:
    preferred = [
        "Malgun Gothic",
        "Noto Sans CJK KR",
        "Noto Sans KR",
        "NanumGothic",
        "AppleGothic",
        "DejaVu Sans",
    ]
    available = {f.name for f in font_manager.fontManager.ttflist}
    for name in preferred:
        if name in available:
            mpl.rcParams["font.family"] = name
            break
    mpl.rcParams["axes.unicode_minus"] = False


def normalize_0_100(series: pd.Series, higher_is_better: bool = True) -> pd.Series:
    s = pd.to_numeric(series, errors="coerce")
    if s.isna().all():
        return pd.Series(np.nan, index=series.index)
    mn, mx = s.min(), s.max()
    if pd.isna(mn) or pd.isna(mx) or np.isclose(mx, mn):
        return pd.Series(50.0, index=series.index)
    norm = (s - mn) / (mx - mn) * 100.0
    if not higher_is_better:
        norm = 100.0 - norm
    return norm


def _read_table_with_fallback(path: Path, required_columns: List[str] | None = None) -> pd.DataFrame:
    # 확장자가 잘못 바뀐 경우(예: xlsx -> csv)까지 대응
    with path.open("rb") as f:
        signature = f.read(4)

    if signature == b"PK\x03\x04":
        # 확장자만 csv인 xlsx 파일 처리
        temp_xlsx = Path(tempfile.gettempdir()) / f"{path.stem}_tmp_read.xlsx"
        shutil.copyfile(path, temp_xlsx)
        excel_file = pd.ExcelFile(temp_xlsx)
        non_empty_sheets = [name for name in excel_file.sheet_names if not pd.read_excel(temp_xlsx, sheet_name=name).empty]
        target_sheet = non_empty_sheets[0] if non_empty_sheets else excel_file.sheet_names[0]
        df = pd.read_excel(temp_xlsx, sheet_name=target_sheet)
        if required_columns and not set(required_columns).issubset(df.columns):
            raise ValueError(f"필수 컬럼 누락: {required_columns}")
        return df

    encodings = ["utf-8-sig", "cp949", "euc-kr", "utf-8"]
    last_error: Exception | None = None

    for enc in encodings:
        try:
            df = pd.read_csv(path, encoding=enc)
            if required_columns and not set(required_columns).issubset(df.columns):
                continue
            return df
        except Exception as exc:
            last_error = exc

    if last_error is not None:
        raise last_error
    raise ValueError(f"파일을 읽을 수 없습니다: {path}")


@st.cache_data
def load_data(base_dir: str) -> pd.DataFrame:
    root = Path(base_dir)
    unified_path = root / "파트별_순위_점수_최종.csv"
    if not unified_path.exists():
        raise FileNotFoundError("파트별_순위_점수_최종.csv 파일을 찾을 수 없습니다.")

    # 단일 CSV 컬럼(UTF-8)
    col_district = "\uc790\uce58\uad6c"
    col_housing_monthly = "\uc8fc\uac70_\uc911\uc704\uc6d4\ubd80\ub2f4(\ub9cc\uc6d0)"
    col_housing_score = "\uc8fc\uac70_\uc810\uc218"
    col_welfare_score = "\ubcf5\uc9c0_\uc810\uc218"
    col_transport_score = "\uad50\ud1b5_\uc810\uc218"
    col_culture_score = "\ubb38\ud654_\uc810\uc218"

    unified = _read_table_with_fallback(
        unified_path,
        required_columns=[
            col_district,
            col_housing_monthly,
            col_housing_score,
            col_welfare_score,
            col_transport_score,
            col_culture_score,
        ],
    )

    df = unified.rename(
        columns={
            col_district: "district",
            col_housing_monthly: "housing_monthly_cost_median",
            col_housing_score: "housing_score",
            col_welfare_score: "welfare_score",
            col_transport_score: "transport_score",
            col_culture_score: "culture_score",
        }
    )[
        [
            "district",
            "housing_monthly_cost_median",
            "housing_score",
            "welfare_score",
            "culture_score",
            "transport_score",
        ]
    ].copy()

    for col in ["housing_monthly_cost_median", "housing_score", "welfare_score", "culture_score", "transport_score"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    df = df.dropna(subset=["district"]).reset_index(drop=True)

    for col in ["housing_score", "welfare_score", "culture_score", "transport_score"]:
        df[col] = df[col].fillna(df[col].median())

    df["housing_monthly_cost_median"] = df["housing_monthly_cost_median"].fillna(
        df["housing_monthly_cost_median"].median()
    )

    return df


def extract_seoul_gu_from_address(raw: object) -> str | None:
    if raw is None:
        return None
    try:
        if isinstance(raw, float) and np.isnan(raw):
            return None
    except TypeError:
        pass
    s = str(raw).strip()
    if not s:
        return None
    m = re.search(r"서울특별시\s+(?:서울\s+)?([가-힣]{2,12}구)", s)
    return m.group(1) if m else None


@st.cache_data
def load_gu_product_diversity(base_dir: str) -> pd.Series:
    """구별 모범업소 데이터에서 서로 다른 상품명 개수(품목 다양성 원시값)."""
    root = Path(base_dir)
    diversity = pd.Series(dtype=np.float64)
    model_path = root / "서울시 가격안정 모범업소 상품목록 현황.csv"
    addr_col = "업소 주소"
    if model_path.exists():
        mdf = _read_table_with_fallback(model_path)
        if addr_col in mdf.columns and "상품명" in mdf.columns:
            mdf = mdf.copy()
            mdf["_gu"] = mdf[addr_col].map(extract_seoul_gu_from_address)
            diversity = mdf.dropna(subset=["_gu"]).groupby("_gu")["상품명"].nunique()
    return diversity


@st.cache_data
def load_gu_cheap_store_counts(base_dir: str) -> pd.Series:
    """착한가격업소 CSV 주소 기준 자치구별 업소 건수."""
    root = Path(base_dir)
    counts = pd.Series(dtype=np.float64)
    cheap_path = root / "서울시 착한가격업소 현황.csv"
    addr_col = "업소 주소"
    if cheap_path.exists():
        cdf = _read_table_with_fallback(cheap_path)
        if addr_col in cdf.columns:
            gu_s = cdf[addr_col].map(extract_seoul_gu_from_address)
            counts = gu_s.dropna().astype(str).value_counts()
    return counts


def zscore_across_districts(series: pd.Series, ddof: int = 1) -> pd.Series:
    """
    Z = (값 − 전체 자치구 평균) / 표준편차
    ddof=1: 표본 표준편차(n−1), Excel STDEV.S·일반 통계 소프트와 동일.
    ddof=0: 모집단 표준편차(n).
    """
    s = pd.to_numeric(series, errors="coerce")
    mu = float(s.mean())
    sigma = float(s.std(ddof=ddof))
    if sigma == 0.0 or np.isnan(sigma):
        return pd.Series(0.0, index=series.index)
    return (s - mu) / sigma


def _z_scores_pstdev_merge(records: List[dict], key: str, out_key: str) -> None:
    """generate_scatterplots.merge_data 의 z_scores 와 동일: mean + statistics.pstdev, std==0 이면 1."""
    values = [float(r[key]) for r in records]
    mean = statistics.mean(values)
    std = statistics.pstdev(values) if len(values) > 1 else 0.0
    if std == 0.0:
        std = 1.0
    for r in records:
        r[out_key] = (float(r[key]) - mean) / std


@st.cache_data
def merge_scatter_records_generate_script_style(base_dir: str) -> pd.DataFrame | None:
    """
    generate_scatterplots.py 의 merge_data() 와 동일 파이프라인:
    교통·복지·주거 CSV 교집합, 총문화지표는 문화/문화.csv.xlsx 시트가 있으면 우선,
    없으면 파트별_순위_점수_최종.csv 의 총문화지표.
    culture_z 는 log1p(culture_per_10k) 에 대한 Z.
    """
    root = Path(base_dir)
    t_path = root / "교통" / "교통.csv"
    w_path = root / "복지" / "복지.csv"
    h_path = root / "주거" / "주거.csv"
    unified_path = root / "파트별_순위_점수_최종.csv"
    culture_xlsx = root / "문화" / "문화.csv.xlsx"

    if not all(p.exists() for p in (t_path, w_path, h_path)):
        return None

    tdf = pd.read_csv(t_path, encoding="utf-8-sig")
    wdf = pd.read_csv(w_path, encoding="utf-8-sig")
    hdf = pd.read_csv(h_path, encoding="utf-8-sig")

    req_w = ["자치구", "착한가격_만명당", "품목다양성_만명당"]
    if not all(c in wdf.columns for c in req_w) or "district_kr" not in tdf.columns:
        return None

    culture_series: pd.Series | None = None
    if culture_xlsx.exists():
        try:
            cdf = pd.read_excel(
                culture_xlsx,
                sheet_name="자치구별_문화시설_카테고리별_통합",
                engine="openpyxl",
            )
            if "자치구" in cdf.columns and COL_CULTURE_TOTAL in cdf.columns:
                culture_series = cdf.set_index(COL_DISTRICT)[COL_CULTURE_TOTAL].astype(float)
        except Exception:
            culture_series = None
    if culture_series is None:
        if not unified_path.exists():
            return None
        udf = pd.read_csv(unified_path, encoding="utf-8-sig")
        if COL_DISTRICT not in udf.columns or COL_CULTURE_TOTAL not in udf.columns:
            return None
        culture_series = udf.set_index(COL_DISTRICT)[COL_CULTURE_TOTAL].astype(float)

    transport = tdf.drop_duplicates("district_kr").set_index("district_kr")
    welfare = wdf.drop_duplicates("자치구").set_index("자치구")

    # 주거: 자치구명별 총월부담 중앙값 (generate_scatterplots read_housing 과 동일)
    hdf["_burden"] = pd.to_numeric(hdf[COL_TOTAL_MONTHLY], errors="coerce")
    housing_med = hdf.groupby(COL_DISTRICT_NAME)["_burden"].median()

    districts = sorted(
        set(transport.index.astype(str))
        & set(welfare.index.astype(str))
        & set(housing_med.index.astype(str))
        & set(culture_series.index.astype(str))
    )
    if not districts:
        return None

    merged: List[dict] = []
    for d in districts:
        pop = int(transport.loc[d, "resident_population"])
        if pop <= 0:
            continue
        ct = float(culture_series.loc[d])
        culture_per_10k = ct / pop * 10000.0
        merged.append(
            {
                "district": d,
                "population": pop,
                "transport_index": float(transport.loc[d, "transport_index"]),
                "good_price_per_10k": float(welfare.loc[d, "착한가격_만명당"]),
                "variety_per_10k": float(welfare.loc[d, "품목다양성_만명당"]),
                "culture_total": ct,
                "culture_per_10k": culture_per_10k,
                "median_burden": float(housing_med.loc[d]),
                "culture_log": math.log1p(culture_per_10k),
            }
        )

    _z_scores_pstdev_merge(merged, "transport_index", "transport_z")
    _z_scores_pstdev_merge(merged, "culture_log", "culture_z")
    _z_scores_pstdev_merge(merged, "median_burden", "burden_z")
    _z_scores_pstdev_merge(merged, "good_price_per_10k", "good_price_z")
    _z_scores_pstdev_merge(merged, "variety_per_10k", "variety_z")

    return pd.DataFrame(merged)


def apply_weighted_scatter_axis_scores(
    out: pd.DataFrame,
    selected_keys: List[str],
    raw_weights: Dict[str, float],
    *,
    scatter_use_weights: bool,
) -> pd.DataFrame:
    """
    burden_z, good_price_z, transport_z, culture_z, variety_z 열이 있어야 합니다.
    히트맵과 동일: 가성비 축=housing·welfare, 인프라 축=transport·culture·welfare(품목).
    """
    out = out.copy()
    burden_z = out["burden_z"]
    good_price_z = out["good_price_z"]
    transport_z = out["transport_z"]
    culture_z = out["culture_z"]
    variety_z = out["variety_z"]
    rw = {k: float(raw_weights.get(k, 0.0)) for k in ("housing", "welfare", "culture", "transport")}

    if not scatter_use_weights:
        out["affordability_score"] = ((-burden_z) + good_price_z) / 2.0
        out["infra_score"] = (transport_z + culture_z + variety_z) / 3.0
    else:
        aff_acc = pd.Series(0.0, index=out.index)
        w_x = 0.0
        if "housing" in selected_keys:
            w = rw["housing"]
            aff_acc = aff_acc + (-burden_z) * w
            w_x += w
        if "welfare" in selected_keys:
            w = rw["welfare"]
            aff_acc = aff_acc + good_price_z * w
            w_x += w
        if w_x > 0 and not np.isclose(w_x, 0.0):
            out["affordability_score"] = aff_acc / w_x
        else:
            out["affordability_score"] = ((-burden_z) + good_price_z) / 2.0

        inf_acc = pd.Series(0.0, index=out.index)
        w_y = 0.0
        if "transport" in selected_keys:
            w = rw["transport"]
            inf_acc = inf_acc + transport_z * w
            w_y += w
        if "culture" in selected_keys:
            w = rw["culture"]
            inf_acc = inf_acc + culture_z * w
            w_y += w
        if "welfare" in selected_keys:
            w = rw["welfare"]
            inf_acc = inf_acc + variety_z * w
            w_y += w
        if w_y > 0 and not np.isclose(w_y, 0.0):
            out["infra_score"] = inf_acc / w_y
        else:
            out["infra_score"] = (transport_z + culture_z + variety_z) / 3.0

    out["x_plot"] = out["affordability_score"]
    out["y_plot"] = out["infra_score"]

    def quadrant_label(row: pd.Series) -> str:
        x, y = float(row["x_plot"]), float(row["y_plot"])
        if x >= 0 and y >= 0:
            return "q_tr"
        if x < 0 and y >= 0:
            return "q_tl"
        if x < 0 and y < 0:
            return "q_bl"
        return "q_br"

    out["quadrant"] = out.apply(quadrant_label, axis=1)
    colors_map = {
        "q_tr": "#16A34A",
        "q_tl": "#FB923C",
        "q_bl": "#94A3B8",
        "q_br": "#2563EB",
    }
    out["marker_color"] = out["quadrant"].map(colors_map)
    return out


def build_value_infra_scatter_frame(
    df: pd.DataFrame,
    base_dir: str,
    selected_keys: List[str],
    raw_weights: Dict[str, float],
    *,
    scatter_use_weights: bool = False,
    z_ddof: int = 1,
) -> pd.DataFrame:
    """
    Z는 자치구 전역 동일 (ddof로 표준편차 정의 선택).
    scatter_use_weights=False: 가성비 = ((-burden_z)+good_price_z)/2, 인프라 = (tz+cz+vz)/3
    scatter_use_weights=True: 축별 가중 평균(선택 항목·슬라이더). 가중치 합 0이면 균등 공식으로 폴백.
    """
    diversity = load_gu_product_diversity(base_dir)
    cheap_counts = load_gu_cheap_store_counts(base_dir)
    out = df[
        ["district", "housing_monthly_cost_median", "transport_score", "culture_score"]
    ].copy()
    out["cheap_count"] = out["district"].map(cheap_counts).fillna(0).astype(float)
    out["product_diversity"] = out["district"].map(diversity).fillna(0).astype(float)

    zf = lambda ser: zscore_across_districts(ser, ddof=z_ddof)
    out["burden_z"] = zf(out["housing_monthly_cost_median"])
    out["good_price_z"] = zf(out["cheap_count"])
    out["transport_z"] = zf(out["transport_score"])
    out["culture_z"] = zf(out["culture_score"])
    out["variety_z"] = zf(out["product_diversity"])

    return apply_weighted_scatter_axis_scores(
        out,
        selected_keys,
        raw_weights,
        scatter_use_weights=scatter_use_weights,
    )


def plot_value_infra_scatter(scatter_df: pd.DataFrame) -> go.Figure:
    # 축 여유와 최소 반경을 줄이면 초기 뷰가 데이터에 더 가깝게 붙어(확대된 것처럼) 보입니다.
    _pad = 0.18
    _axis_floor = 1.85
    xmax = float(np.nanmax(np.abs(scatter_df["x_plot"].to_numpy()))) + _pad
    ymax = float(np.nanmax(np.abs(scatter_df["y_plot"].to_numpy()))) + _pad
    xr = max(xmax, _axis_floor)
    yr = max(ymax, _axis_floor)

    fig = go.Figure()
    fig.add_trace(
        go.Scatter(
            x=scatter_df["x_plot"],
            y=scatter_df["y_plot"],
            mode="markers+text",
            text=scatter_df["district"],
            textposition="top center",
            textfont=dict(size=11, color=COLORS["text_main"], family="Malgun Gothic, Noto Sans KR, sans-serif"),
            marker=dict(
                size=13,
                color=scatter_df["marker_color"],
                line=dict(width=1.5, color="#FFFFFF"),
            ),
            hovertemplate=(
                "<b>%{text}</b><br>"
                "가성비 점수: %{x:.3f}<br>"
                "인프라 점수: %{y:.3f}<extra></extra>"
            ),
        )
    )
    fig.add_hline(y=0, line_dash="dash", line_color="#CBD5E1", line_width=1.5)
    fig.add_vline(x=0, line_dash="dash", line_color="#CBD5E1", line_width=1.5)

    fig.add_annotation(
        xref="paper",
        yref="paper",
        x=0.98,
        y=0.96,
        xanchor="right",
        yanchor="top",
        text="가성비·인프라 모두 우수",
        showarrow=False,
        font=dict(size=12, color="#16A34A"),
    )
    fig.add_annotation(
        xref="paper", yref="paper", x=0.02, y=0.96, xanchor="left", yanchor="top",
        text="인프라 우수 · 가성비 상대 열위", showarrow=False, font=dict(size=12, color="#EA580C"),
    )
    fig.add_annotation(
        xref="paper", yref="paper", x=0.02, y=0.06, xanchor="left", yanchor="bottom",
        text="가성비·인프라 상대 열위", showarrow=False, font=dict(size=12, color="#64748B"),
    )
    fig.add_annotation(
        xref="paper", yref="paper", x=0.98, y=0.06, xanchor="right", yanchor="bottom",
        text="가성비 우수 · 인프라 상대 열위", showarrow=False, font=dict(size=12, color="#2563EB"),
    )

    fig.update_layout(
        title=dict(
            text="<b>가성비 vs 인프라 산점도</b>",
            x=0.5,
            xanchor="center",
            font=dict(size=24, color=COLORS["text_main"], family="Malgun Gothic, Noto Sans KR, sans-serif"),
        ),
        xaxis=dict(
            title=dict(text="가성비 점수 (affordability_score)", font=dict(size=13)),
            range=[-xr, xr],
            zeroline=False,
            gridcolor="rgba(21,34,56,0.09)",
            showgrid=True,
        ),
        yaxis=dict(
            title=dict(text="생활 인프라 종합점수 (infra_score)", font=dict(size=13)),
            range=[-yr, yr],
            zeroline=False,
            gridcolor="rgba(21,34,56,0.09)",
            showgrid=True,
        ),
        paper_bgcolor=COLORS["page_bg"],
        plot_bgcolor="#FFFFFF",
        height=640,
        margin=dict(l=56, r=36, t=88, b=56),
        showlegend=False,
        # 기본: 드래그로 차트 이동(pan). 상단 모드바에서 박스 확대(zoom)로 전환 가능.
        dragmode="pan",
    )
    return fig


def render_value_infra_scatter_tab(
    df: pd.DataFrame,
    base_dir: Path,
    selected_keys: List[str],
    raw_weights: Dict[str, float],
) -> None:
    merged = merge_scatter_records_generate_script_style(str(base_dir))
    if merged is not None and not merged.empty:
        scatter_df = apply_weighted_scatter_axis_scores(
            merged,
            selected_keys,
            raw_weights,
            scatter_use_weights=SCATTER_USE_WEIGHTS,
        )
    else:
        scatter_df = build_value_infra_scatter_frame(
            df,
            str(base_dir),
            selected_keys,
            raw_weights,
            scatter_use_weights=SCATTER_USE_WEIGHTS,
            z_ddof=SCATTER_Z_DDOF,
        )
    fig = plot_value_infra_scatter(scatter_df)
    st.plotly_chart(
        fig,
        use_container_width=True,
        config={
            "displayModeBar": True,
            "displaylogo": False,
            "scrollZoom": True,
            "doubleClick": "reset",
        },
    )
    render_expander_scatter_calculations()


def render_expander_scatter_calculations() -> None:
    """산점도 탭 하단: 축 가중치·사분면 안내 (히트맵과 동일한 설정 기준)."""
    use_w = SCATTER_USE_WEIGHTS
    common_footer = """
            ##### 사분면·색
            - 가성비·인프라 점수가 각각 **0 이상 / 미만**인 네 구역입니다.
            - 우상단(녹)·좌상단(주황)·좌하단(회)·우하단(파랑).

            ##### 참고
            - 히트맵의 **기준 동·교통 거리 보정**은 종합 점수에만 쓰이고, 이 산점도 축의 교통 Z에는 넣지 않습니다.
            """
    if use_w:
        body = """
            ##### 축 점수와 가중치
            히트맵과 같이 사이드바 **반영 항목·가중치**로 가성비·인프라 두 축을 만듭니다.

            **burden_z**, **good_price_z**, **transport_z** 등은 구마다 단위가 달라서, 서울시 자치구 전체를 기준으로 맞춘 상대 점수(Z)입니다.

            - **가성비 축**: 선택 항목 중 **주거** → `(-burden_z) × 가중치`, **복지** → `good_price_z × 가중치` 를 더한 뒤, 위 두 항목 가중치 **합**으로 나눕니다.
            - **인프라 축**: **교통** → `transport_z`, **문화** → `culture_z`, **복지** → `variety_z` 에 각각 대응하는 가중치를 곱해 더하고, 세 항목 중 **선택된 것만** 가중치 합으로 나눕니다.
            - 해당 축에 쓸 선택 항목이 없거나 가중치 합이 0이면 **균등 폴백**: 가성비 `= ((-burden_z)+good_price_z)/2`, 인프라 `=(transport_z+culture_z+variety_z)/3`.
            """
    else:
        body = """
            ##### 축 점수 (균등)
            가중치 없이 두 축만 씁니다. 주거·복지·교통·문화 관련 지표는 자치구 전체를 기준으로 맞춘 상대 점수(Z)입니다.

            - 가성비 `= ((-burden_z)+good_price_z)/2`
            - 인프라 `=(transport_z+culture_z+variety_z)/3`
            """
    with st.expander("산점도 계산 방식", expanded=False):
        st.markdown(body + common_footer)


def render_expander_heatmap_calculations(distance_weight_pct: int) -> None:
    with st.expander("히트맵·종합 순위 계산 방식", expanded=False):
        st.markdown(
            f"""
            ##### 데이터 출처
            - `파트별_순위_점수_최종.csv`의 자치구별 **주거·복지·문화·교통** 점수를 사용합니다.

            ##### 교통 점수 거리 반영 (기준 마커가 있을 때만)
            - 기준 동을 입력하고 좌표가 매칭된 경우에만 적용됩니다.
            - `w` = 현재 사이드바 **교통 점수 거리 반영** 값 ÷ 100 → **지금 설정 기준 `w = {distance_weight_pct / 100:.2f}`** 입니다.
            - 구별로 **구 중심점과 마커 좌표 사이의 대원 거리(km)** 를 구합니다.
            - 거리 전체를 25개 구에서 **0~100으로 정규화**한 값을 **거리점수**로 둡니다 (**가까울수록 점수 높음**).
            - 최종 교통 점수:
            ```
            교통_보정 = (1 − w) × 교통_원본 + w × 거리점수
            ```
            - 마커가 없거나 매칭 실패 시 **교통_원본**(CSV)만 사용합니다.

            ##### 종합 점수
            - 사이드바에서 **선택한 항목**만 포함합니다.
            - 가중치 합이 0이면 선택 항목에 **균등 가중**(1/n)을 씁니다. 그렇지 않으면 가중치를 합으로 나눠 정규화합니다.
            ```
            종합점수 = Σ (정규화된 가중치_i × 해당 항목 점수_i)
            ```
            - 항목은 주거·복지·문화·교통 점수 열과 대응됩니다.

            ##### 지도·순위
            - 위 종합 점수로 **순위**를 매기고, 구별 히트맵 색은 Plotly·Folium 모두 동일한 **5스톱 색 스케일**(구간 내 선형 보간)으로 맞춥니다.
            """
        )


# 공공데이터 바로가기 탭: 로컬 가공 파일 다운로드용 (상대 경로, 설명)
PROCESSED_DATA_DOWNLOADS: List[Tuple[str, str]] = [
    ("파트별_순위_점수_최종.csv", "통합 순위·점수 (히트맵·종합 순위 기준)"),
    ("교통/교통.csv", "구별 교통 지수·인구·정류소 등"),
    ("복지/복지.csv", "복지지수·착한가격·품목다양성 만명당 등"),
    ("주거/주거.csv", "전월세 원천·총월부담 (용량 큼)"),
    ("서울시 착한가격업소 현황.csv", "착한가격 업소 주소 기준 원천"),
    ("서울시 가격안정 모범업소 상품목록 현황.csv", "모범업소 상품·품목 다양성 원천"),
    ("피벗차트용_서울시_문화시설_통합(피벗차트).csv", "문화시설 피벗·통계용 가공"),
    ("공공임대_LH행복주택.csv", "공공임대 LH 행복주택 연계"),
]
# 선택: 문화 산점도 원천과 동일한 엑셀이 있을 때만 표시
PROCESSED_OPTIONAL_FILES: List[Tuple[str, str]] = [
    ("문화/문화.csv.xlsx", "문화시설 통합(엑셀·산점도 문화 총문화지표 원천)"),
]


@st.cache_data(show_spinner=False)
def _cached_file_bytes_for_download(abs_path: str, mtime_ns: int) -> bytes:
    """mtime_ns 가 바뀌면 캐시 무효화. 대용량 CSV 재읽기 방지."""
    return Path(abs_path).read_bytes()


def _portal_ext_link(label: str, url: str, accent: str = "#1B4F72") -> str:
    return (
        '<li style="margin:0.42rem 0;list-style:none;padding:0;">'
        f'<a class="portal-link" href="{escape(url)}" target="_blank" rel="noopener noreferrer" '
        'style="display:inline-flex;align-items:flex-start;gap:0.45rem;'
        f'color:{accent};font-weight:600;font-size:0.92rem;text-decoration:none;'
        'line-height:1.45;border-radius:8px;padding:0.28rem 0.35rem;margin:-0.28rem -0.35rem;">'
        '<span style="flex-shrink:0;opacity:0.85;">↗</span>'
        f"<span>{escape(label)}</span></a></li>"
    )


def render_public_data_portal_tab(base_dir: Path) -> None:
    """PPT형 구조도와 유사하게 분류별 공공데이터 링크 + 로컬 가공 CSV 다운로드."""
    urls = {
        "rent": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/5858.do",
        "cheap": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/1122.do",
        "model": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/1123.do",
        "bus": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/21681.do",
        "metro": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/29166.do",
        "traffic_modal": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/21321.do",
        "culture": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/533.do",
        "culture_stat_hall": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/20708.do",
        "culture_stat_cinema": "https://data.seoul.go.kr/bsp/wgs/dataView/data300View/21008.do",
    }
    st.markdown(
        f"""
        <style>
            .portal-branch {{
                display: flex;
                flex-wrap: wrap;
                gap: 1rem;
                justify-content: stretch;
                align-items: stretch;
            }}
            .portal-card {{
                flex: 1 1 220px;
                min-width: 200px;
                border-radius: 16px;
                padding: 1.15rem 1.2rem 1.05rem;
                border: 1px solid rgba(21,34,56,0.1);
                box-shadow: 0 6px 22px rgba(21,34,56,0.06);
            }}
            .portal-card ul {{ margin: 0; padding: 0; }}
            .portal-card a.portal-link:hover {{
                text-decoration: underline;
                opacity: 0.88;
            }}
        </style>
        <div style="margin-bottom: 0.25rem;">
            <div style="display:flex;align-items:center;gap:0.85rem;padding:0.95rem 1.35rem;
                background:linear-gradient(125deg,#163E5C 0%,{COLORS["accent"]} 48%,#2980B9 100%);
                color:#fff;border-radius:16px;
                box-shadow:0 8px 28px rgba(27,79,114,0.22);margin-bottom:1.15rem;">
                <span style="font-size:2rem;line-height:1;">🏛️</span>
                <div>
                    <div style="font-size:1.22rem;font-weight:800;letter-spacing:-0.03em;">서울시 공공 데이터</div>
                    <div style="font-size:0.84rem;opacity:0.93;margin-top:0.2rem;line-height:1.45;">
                        분석에 활용한 원천 데이터 · 서울 열린데이터광장·공공데이터포털로 바로 이동합니다.</div>
                </div>
            </div>
            <div class="portal-branch">
                <div class="portal-card" style="background:linear-gradient(180deg,#E8F4FC 0%,#F8FBFE 100%);
                    border-color:rgba(30,136,229,0.22);">
                    <div style="display:flex;align-items:center;gap:0.65rem;margin-bottom:0.75rem;">
                        <span style="width:46px;height:46px;border-radius:50%;background:#1976D2;color:#fff;
                            display:flex;align-items:center;justify-content:center;font-size:1.35rem;">🏠</span>
                        <strong style="font-size:1.05rem;color:#0D47A1;">주거 데이터</strong>
                    </div>
                    <ul>{_portal_ext_link("서울시 부동산 전월세가 정보", urls["rent"], "#0D47A1")}</ul>
                </div>
                <div class="portal-card" style="background:linear-gradient(180deg,#E8F5E9 0%,#FAFDFA 100%);
                    border-color:rgba(46,125,50,0.2);">
                    <div style="display:flex;align-items:center;gap:0.65rem;margin-bottom:0.75rem;">
                        <span style="width:46px;height:46px;border-radius:50%;background:#2E7D32;color:#fff;
                            display:flex;align-items:center;justify-content:center;font-size:1.2rem;">💚</span>
                        <strong style="font-size:1.05rem;color:#1B5E20;">복지 데이터</strong>
                    </div>
                    <ul>
                        {_portal_ext_link("착한가격업소 현황", urls["cheap"], "#1B5E20")}
                        {_portal_ext_link("가격안정 모범업소 현황", urls["model"], "#1B5E20")}
                    </ul>
                </div>
                <div class="portal-card" style="background:linear-gradient(180deg,#FFF8E1 0%,#FFFCF5 100%);
                    border-color:rgba(245,176,65,0.35);">
                    <div style="display:flex;align-items:center;gap:0.65rem;margin-bottom:0.75rem;">
                        <span style="width:46px;height:46px;border-radius:50%;background:#F57F17;color:#fff;
                            display:flex;align-items:center;justify-content:center;font-size:1.25rem;">🚇</span>
                        <strong style="font-size:1.05rem;color:#E65100;">교통 데이터</strong>
                    </div>
                    <ul>
                        {_portal_ext_link("시내버스 정류소 현황", urls["bus"], "#E65100")}
                        {_portal_ext_link("서울교통공사_자치구별지하철역정보", urls["metro"], "#E65100")}
                        {_portal_ext_link("서울시 1일 교통수단별 통행현황(분담률) 통계", urls["traffic_modal"], "#E65100")}
                    </ul>
                </div>
                <div class="portal-card" style="background:linear-gradient(180deg,#F3E5F5 0%,#FCFAFD 100%);
                    border-color:rgba(123,31,162,0.2);">
                    <div style="display:flex;align-items:center;gap:0.65rem;margin-bottom:0.75rem;">
                        <span style="width:46px;height:46px;border-radius:50%;background:#7B1FA2;color:#fff;
                            display:flex;align-items:center;justify-content:center;font-size:1.25rem;">🎭</span>
                        <strong style="font-size:1.05rem;color:#4A148C;">문화 데이터</strong>
                    </div>
                    <ul>
                        {_portal_ext_link("서울시 문화공간 정보", urls["culture"], "#4A148C")}
                        {_portal_ext_link("서울시 문화공간(공연장) 통계", urls["culture_stat_hall"], "#4A148C")}
                        {_portal_ext_link("서울시 문화공간(영화관) 통계", urls["culture_stat_cinema"], "#4A148C")}
                    </ul>
                </div>
            </div>
            <div style="margin-top:1.35rem;padding:1.05rem 1.25rem;border-radius:16px;
                border:1px solid rgba(21,34,56,0.12);background:linear-gradient(135deg,#F8FAFC 0%,#EEF2F7 100%);
                box-shadow:0 4px 18px rgba(21,34,56,0.06);">
                <div style="display:flex;align-items:center;gap:0.65rem;margin-bottom:0.45rem;">
                    <span style="font-size:1.55rem;line-height:1;">📁</span>
                    <div>
                        <div style="font-size:1.08rem;font-weight:800;color:{COLORS["text_main"]};letter-spacing:-0.02em;">
                            팀에서 가공·통합한 데이터 파일</div>
                        <div style="font-size:0.84rem;color:{COLORS["text_sub"]};margin-top:0.25rem;line-height:1.5;">
                            대시보드와 동일 폴더의 CSV·엑셀을 브라우저에서 바로 저장합니다.</div>
                    </div>
                </div>
            </div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    root = Path(base_dir).resolve()
    entries: List[Tuple[Path, str, str]] = []
    for rel, desc in PROCESSED_DATA_DOWNLOADS:
        p = root / rel
        if p.is_file():
            entries.append((p, rel, desc))
    for rel, desc in PROCESSED_OPTIONAL_FILES:
        p = root / rel
        if p.is_file():
            entries.append((p, rel, desc))

    if entries:
        n = len(entries)
        cols_per_row = 2
        for i in range(0, n, cols_per_row):
            row_cols = st.columns(cols_per_row)
            for j in range(cols_per_row):
                idx = i + j
                if idx >= n:
                    break
                path_obj, rel, desc = entries[idx]
                try:
                    st_m = path_obj.stat()
                    data_bytes = _cached_file_bytes_for_download(
                        str(path_obj.resolve()), int(getattr(st_m, "st_mtime_ns", int(st_m.st_mtime * 1e9)))
                    )
                except OSError:
                    continue
                safe_name = path_obj.name
                with row_cols[j]:
                    st.download_button(
                        label=f"⬇ {safe_name}",
                        data=data_bytes,
                        file_name=safe_name,
                        mime=(
                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                            if safe_name.lower().endswith(".xlsx")
                            else "text/csv"
                        ),
                        key=f"proc_csv_dl_{idx}_{safe_name}",
                        use_container_width=True,
                    )
                    st.caption(desc)
    else:
        st.info("가공 CSV 경로를 찾지 못했습니다. 앱과 같은 폴더에 `파트별_순위_점수_최종.csv` 등이 있는지 확인하세요.")

    st.caption(
        "상단 링크는 외부 사이트로 이동합니다. 서울 열린데이터광장: [data.seoul.go.kr](https://data.seoul.go.kr), "
        "공공데이터포털: [data.go.kr](https://www.data.go.kr). "
        "다운로드는 현재 앱 기준 폴더의 파일과 동일한 내용입니다."
    )


def build_composite_score(
    df: pd.DataFrame, selected: List[str], weights: Dict[str, float]
) -> pd.DataFrame:
    out = df.copy()
    selected_cols = [f"{k}_score" for k in selected]
    used_weights = np.array([weights[k] for k in selected], dtype=float)
    weight_sum = used_weights.sum()
    if np.isclose(weight_sum, 0.0):
        used_weights = np.ones_like(used_weights) / len(used_weights)
    else:
        used_weights = used_weights / weight_sum

    score_matrix = out[selected_cols].to_numpy()
    out["composite_score"] = np.dot(score_matrix, used_weights)
    out = out.sort_values("composite_score", ascending=False).reset_index(drop=True)
    out["rank"] = np.arange(1, len(out) + 1)
    return out


def color_for_score(score: float) -> str:
    bins = [20, 40, 60, 80]
    if score <= bins[0]:
        return RAMP[0]
    if score <= bins[1]:
        return RAMP[1]
    if score <= bins[2]:
        return RAMP[2]
    if score <= bins[3]:
        return RAMP[3]
    return RAMP[4]


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.strip().lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def heatmap_ramp_linear_rgb(score: float) -> tuple[int, int, int]:
    """구간별 해석 막대·히트맵과 동일하게 RAMP 5스톱을 0~100에서 선형 보간.

    높은 점수 → RAMP[0](우수), 낮은 점수 → RAMP[4](열위). Choropleth colorscale 과 같은 방향.
    """
    t = float(np.clip(score, 0.0, 100.0)) / 100.0
    t = 1.0 - t
    n_seg = len(RAMP) - 1
    x = t * n_seg
    i = int(np.floor(x))
    i = int(np.clip(i, 0, n_seg - 1))
    f = float(x - i)
    r0, g0, b0 = _hex_to_rgb(RAMP[i])
    r1, g1, b1 = _hex_to_rgb(RAMP[i + 1])
    r = int(round(r0 * (1.0 - f) + r1 * f))
    g = int(round(g0 * (1.0 - f) + g1 * f))
    b = int(round(b0 * (1.0 - f) + b1 * f))
    return r, g, b


def heatmap_ramp_cell_background_rgba(score: float, *, alpha: float) -> str:
    r, g, b = heatmap_ramp_linear_rgb(score)
    return f"rgba({r},{g},{b},{alpha})"


# 상세 비교 표 점수 칸 배경: 히트맵 범례 색과 동일 스케일, 살짝 투명
DETAIL_TABLE_RAMP_BG_ALPHA = 0.42


def score_style(val: float) -> str:
    c = color_for_score(float(val))
    return f"background-color: {c}; color: {COLORS['text_main']}; font-weight: 700;"


def html_top3_rank_row(
    rank: int,
    district: str,
    score: float,
    accent: str,
    badge_bg: str,
    is_last: bool,
) -> str:
    mb = "0" if is_last else "0.55rem"
    name = escape(str(district))
    return (
        f'<div style="display:flex;justify-content:space-between;align-items:center;gap:0.85rem;'
        f'padding:0.82rem 1.02rem;margin-bottom:{mb};background:#FAFBFD;border-radius:12px;'
        f'border:1px solid rgba(21,34,56,0.06);box-shadow:0 1px 2px rgba(21,34,56,0.04);">'
        f'<div style="display:flex;align-items:center;gap:0.88rem;min-width:0;flex:1;">'
        f'<span style="flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;'
        f'width:2.4rem;height:2.4rem;border-radius:10px;background:{badge_bg};color:{accent};'
        f'font-weight:800;font-size:0.8rem;letter-spacing:-0.03em;">{rank}</span>'
        f'<span style="font-weight:700;color:{COLORS["text_main"]};font-size:0.97rem;'
        f'letter-spacing:-0.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'
        f"{name}</span></div>"
        f'<span style="flex-shrink:0;font-variant-numeric:tabular-nums;font-weight:700;'
        f'font-size:0.91rem;color:{accent};">{score:.1f}'
        f'<span style="font-weight:600;font-size:0.76rem;opacity:0.82;margin-left:2px;">점</span></span></div>'
    )


def html_top3_summary_panel(
    eyebrow: str,
    title: str,
    accent_dark: str,
    accent_mid: str,
    eyebrow_bg: str,
    eyebrow_border: str,
    rank_badge_bg: str,
    rows: List[tuple[int, str, float]],
) -> str:
    header = (
        f'<div style="margin-bottom:1.05rem;padding-bottom:1.02rem;border-bottom:1px solid {COLORS["border_soft"]};">'
        f'<span style="display:inline-block;padding:0.26rem 0.72rem;border-radius:999px;'
        f'background:{eyebrow_bg};border:1px solid {eyebrow_border};color:{accent_dark};'
        f'font-size:0.73rem;font-weight:700;letter-spacing:0.05em;">{escape(eyebrow)}</span>'
        f'<h4 style="margin:0.62rem 0 0 0;font-size:1.07rem;font-weight:700;color:{COLORS["text_main"]};'
        f'letter-spacing:-0.03em;line-height:1.38;">{escape(title)}</h4></div>'
    )
    body = "".join(
        html_top3_rank_row(rk, dist, sc, accent_dark, rank_badge_bg, i == len(rows) - 1)
        for i, (rk, dist, sc) in enumerate(rows)
    )
    return (
        f'<div style="border-radius:16px;border:1px solid rgba(21,34,56,0.08);background:#FFFFFF;'
        f'box-shadow:0 8px 32px rgba(21,34,56,0.07);overflow:hidden;height:100%;">'
        f'<div style="display:flex;align-items:stretch;">'
        f'<div aria-hidden="true" style="flex-shrink:0;width:5px;'
        f'background:linear-gradient(180deg,{accent_mid},{accent_dark});"></div>'
        f'<div style="flex:1;padding:1.28rem 1.38rem 1.22rem 1.28rem;">'
        f"{header}{body}</div></div></div>"
    )


def hex_to_rgb(hex_color: str) -> List[int]:
    value = hex_color.lstrip("#")
    return [int(value[i:i + 2], 16) for i in (0, 2, 4)]


def rgb_for_score(score: float) -> List[int]:
    return hex_to_rgb(color_for_score(score))


def rgb_from_plotly_choropleth_t(t: float) -> List[int]:
    """
    Plotly Choropleth colorscale 과 동일한 5스톱 선형 보간.
    t ∈ [0,1]: 0 → 최저(열위) RAMP[4], 1 → 최고(우수) RAMP[0].
    """
    t = float(max(0.0, min(1.0, t)))
    stops: List[tuple[float, str]] = [
        (0.0, RAMP[4]),
        (0.25, RAMP[3]),
        (0.5, RAMP[2]),
        (0.75, RAMP[1]),
        (1.0, RAMP[0]),
    ]
    for i in range(len(stops) - 1):
        t0, c0 = stops[i]
        t1, c1 = stops[i + 1]
        if t <= t1 or i == len(stops) - 2:
            if t1 <= t0:
                return hex_to_rgb(c1)
            alpha = (t - t0) / (t1 - t0)
            r0, g0, b0 = hex_to_rgb(c0)
            r1, g1, b1 = hex_to_rgb(c1)
            return [
                int(round(r0 + alpha * (r1 - r0))),
                int(round(g0 + alpha * (g1 - g0))),
                int(round(b0 + alpha * (b1 - b0))),
            ]
    return hex_to_rgb(RAMP[0])


def fill_rgb_for_composite_like_plotly(score: float, zmin: float, zmax: float) -> List[int]:
    """종합 점수 구간을 Plotly choropleth 와 같은 방식으로 RGB 로 매핑."""
    if np.isnan(score):
        return [220, 220, 220]
    span = float(zmax) - float(zmin)
    if span <= 1e-9:
        return rgb_from_plotly_choropleth_t(0.5)
    t = (float(score) - float(zmin)) / span
    return rgb_from_plotly_choropleth_t(t)


@st.cache_data
def load_geojson(path: str) -> dict:
    geo_path = Path(path)
    try:
        return json.loads(geo_path.read_text(encoding="utf-8"))
    except UnicodeDecodeError:
        return json.loads(geo_path.read_text(encoding="cp949"))


def normalize_dong_name(text: str) -> str:
    return str(text).strip().replace(" ", "")


def canonicalize_dong_key(text: str) -> str:
    # 역삼1동 -> 역삼동 같이 숫자 차이를 흡수
    key = normalize_dong_name(text)
    key = "".join(ch for ch in key if not ch.isdigit())
    return key


def build_dong_aliases(text: str) -> List[str]:
    """
    동 입력 표기 변형(숫자/가/동 위치 차이)을 흡수하기 위한 별칭 목록.
    예) 성수동2가, 성수2가1동, 성수2가3동
    """
    base = normalize_dong_name(text)
    aliases = {base, canonicalize_dong_key(base), base.replace("·", "").replace("ㆍ", "")}

    # 성수동2가 -> 성수2가 / 성수2가동
    m = re.match(r"^(.+?)동(\d+)가$", base)
    if m:
        aliases.add(f"{m.group(1)}{m.group(2)}가")
        aliases.add(f"{m.group(1)}{m.group(2)}가동")

    # 성수2가1동 -> 성수2가동 / 성수2가
    m = re.match(r"^(.+?\d+가)\d+동$", base)
    if m:
        aliases.add(f"{m.group(1)}동")
        aliases.add(m.group(1))

    # 성수1가1동, 성수2가동 -> 성수동 같이 "n가" 계열을 일반 동명으로 축약
    m = re.match(r"^(.+?)\d+가\d*동$", base)
    if m:
        aliases.add(f"{m.group(1)}동")
    m = re.match(r"^(.+?)\d+가동$", base)
    if m:
        aliases.add(f"{m.group(1)}동")

    return [a for a in aliases if a]


@st.cache_data
def build_dong_centroid_map(base_geojson: dict) -> Dict[str, tuple[float, float]]:
    dong_map: Dict[str, tuple[float, float]] = {}
    for feature in base_geojson.get("features", []):
        props = feature.get("properties", {})
        adm_nm = str(props.get("adm_nm", ""))
        geom = shape(feature["geometry"])
        pt = geom.representative_point()
        lon, lat = float(pt.x), float(pt.y)

        # 매칭 키: 전체 행정동명 + 마지막 동이름 토큰 + 표기 변형 별칭
        for key in build_dong_aliases(adm_nm):
            dong_map[key] = (lon, lat)
        tokens = adm_nm.split()
        if tokens:
            for key in build_dong_aliases(tokens[-1]):
                dong_map[key] = (lon, lat)

            # "강남구 역삼1동" 처럼 구+동 입력도 매칭되게 별칭 추가
            if len(tokens) >= 2:
                gu_dong = f"{tokens[-2]} {tokens[-1]}"
                for key in build_dong_aliases(gu_dong):
                    dong_map[key] = (lon, lat)
    return dong_map


@st.cache_data
def dissolve_to_district_geojson(base_geojson: dict) -> dict:
    grouped: Dict[str, List[dict]] = {}
    for feature in base_geojson.get("features", []):
        props = feature.get("properties", {})
        district_name = props.get("sggnm")
        if not district_name:
            continue
        grouped.setdefault(district_name, []).append(feature)

    dissolved_features: List[dict] = []
    for district_name, features in grouped.items():
        geoms = [shape(f["geometry"]) for f in features]
        merged = unary_union(geoms)
        sample_props = dict(features[0].get("properties", {}))
        sample_props["sggnm"] = district_name
        sample_props["adm_nm"] = district_name
        dissolved_features.append(
            {
                "type": "Feature",
                "geometry": mapping(merged),
                "properties": sample_props,
            }
        )

    return {"type": "FeatureCollection", "features": dissolved_features}


def build_district_centroid_map(district_geojson: dict) -> Dict[str, tuple[float, float]]:
    district_map: Dict[str, tuple[float, float]] = {}
    for feature in district_geojson.get("features", []):
        district_name = str(feature.get("properties", {}).get("sggnm", "")).strip()
        if not district_name:
            continue
        geom = shape(feature["geometry"])
        pt = geom.representative_point()
        district_map[normalize_dong_name(district_name)] = (float(pt.x), float(pt.y))
    return district_map


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return r * c


def adjust_transport_by_marker_distance(
    scored_df: pd.DataFrame,
    district_centroid_map: Dict[str, tuple[float, float]],
    marker_coord: tuple[float, float],
    distance_weight: float = 0.35,
) -> pd.DataFrame:
    out = scored_df.copy()
    marker_lon, marker_lat = marker_coord
    distances = []
    for district_name in out["district"]:
        coord = district_centroid_map.get(str(district_name).strip())
        if coord is None:
            distances.append(np.nan)
            continue
        lon, lat = coord
        distances.append(haversine_km(marker_lon, marker_lat, lon, lat))

    out["distance_to_marker_km"] = pd.Series(distances, index=out.index)
    distance_score = normalize_0_100(out["distance_to_marker_km"], higher_is_better=False)
    out["transport_score_base"] = out["transport_score"]
    out["transport_score"] = (
        (1.0 - distance_weight) * out["transport_score_base"] + distance_weight * distance_score
    )
    return out


def build_inverted_triangle(lon: float, lat: float, size_deg: float = 0.010) -> tuple[list[float], list[float]]:
    """
    지도 좌표 기준 역삼각형(▼) 폴리곤을 생성한다.
    size_deg: 위경도 단위 크기(서울권 기준 시각적 크기 조절값)
    """
    # 경도는 위도에 따라 실제 거리 스케일이 달라져 보정
    lon_scale = 1.0 / max(math.cos(math.radians(lat)), 0.2)
    half_w = size_deg * 0.5 * lon_scale
    h = size_deg
    # 위쪽 두 점 + 아래 꼭짓점(역삼각형)
    tri_lon = [lon - half_w, lon + half_w, lon, lon - half_w]
    tri_lat = [lat + h * 0.45, lat + h * 0.45, lat - h * 0.65, lat + h * 0.45]
    return tri_lon, tri_lat


def build_map_geojson(
    district_geojson: dict,
    score_map: Dict[str, float],
    housing_map: Dict[str, float],
    welfare_map: Dict[str, float],
    culture_map: Dict[str, float],
    transport_map: Dict[str, float],
) -> dict:
    enriched = {"type": district_geojson["type"], "features": []}
    raw_scores = [float(score_map[k]) for k in score_map if not np.isnan(float(score_map[k]))]
    if raw_scores:
        zmin_sc, zmax_sc = float(min(raw_scores)), float(max(raw_scores))
    else:
        zmin_sc, zmax_sc = 0.0, 100.0

    for feature in district_geojson["features"]:
        props = dict(feature.get("properties", {}))
        district_name = props.get("sggnm")
        score = float(score_map.get(district_name, np.nan))
        props["composite_score"] = None if np.isnan(score) else round(score, 2)
        props["housing_score"] = round(float(housing_map.get(district_name, np.nan)), 2) if district_name in housing_map else None
        props["welfare_score"] = round(float(welfare_map.get(district_name, np.nan)), 2) if district_name in welfare_map else None
        props["culture_score"] = round(float(culture_map.get(district_name, np.nan)), 2) if district_name in culture_map else None
        props["transport_score"] = round(float(transport_map.get(district_name, np.nan)), 2) if district_name in transport_map else None
        # Plotly Choroplethmapbox 와 동일: zmin~zmax 선형 정규화 + 동일 colorscale 보간
        props["fill_rgb"] = (
            [220, 220, 220] if np.isnan(score) else fill_rgb_for_composite_like_plotly(score, zmin_sc, zmax_sc)
        )
        props["line_rgb"] = [255, 255, 255]
        new_feature = dict(feature)
        new_feature["properties"] = props
        enriched["features"].append(new_feature)
    return enriched


def _geojson_props_for_folium_tooltip(gj: dict) -> dict:
    """GeoJSON 툴팁 필드의 None/NaN 이 일부 환경에서 레이어 렌더 실패를 유발할 수 있어 정리."""
    out = copy.deepcopy(gj)
    for feature in out.get("features", []):
        p = feature.setdefault("properties", {})
        for key in ("composite_score", "housing_score", "welfare_score", "culture_score", "transport_score"):
            v = p.get(key)
            if v is None:
                p[key] = "—"
            elif isinstance(v, float) and np.isnan(v):
                p[key] = "—"
            elif isinstance(v, (int, float)):
                p[key] = round(float(v), 2)
    return out


def build_label_points(geojson_data: dict) -> List[dict]:
    manual_label_offsets = {
        # 라벨이 경계선에 걸리는 구만 수동 보정 (lon, lat)
        "종로구": (0.0018, -0.0082),
        "양천구": (0.0016, -0.0032),
        "동대문구": (-0.0030, 0.0000),
        "영등포구": (-0.0034, 0.0022),
        "도봉구": (-0.0028, 0.0000),
        "중랑구": (-0.0028, 0.0000),
        "성북구": (-0.0026, 0.0000),
    }
    raw_labels: List[dict] = []
    for feature in geojson_data.get("features", []):
        props = feature.get("properties", {})
        district_name = props.get("sggnm")
        if not district_name:
            continue
        geom = shape(feature["geometry"])
        # 구 내부 중심점 기준(경계 밖으로 나가지 않게)
        label_point = geom.representative_point()
        lon = float(label_point.x)
        lat = float(label_point.y)
        if district_name in manual_label_offsets:
            dx, dy = manual_label_offsets[district_name]
            lon += dx
            lat += dy
        raw_labels.append(
            {
                "district": district_name,
                "label_text": district_name,
                "position": [lon, lat],
                "area": float(geom.area),
            }
        )
    if not raw_labels:
        return []

    # 작은 구는 폰트를 한 단계 낮춘다.
    areas = np.array([r["area"] for r in raw_labels], dtype=float)
    threshold = float(np.quantile(areas, 0.35))
    labels: List[dict] = []
    for row in raw_labels:
        row["font_size"] = 12 if row["area"] <= threshold else 13
        labels.append(row)
    return labels


def build_marker_dataframe(
    marker_source_df: pd.DataFrame, dong_centroid_map: Dict[str, tuple[float, float]]
) -> pd.DataFrame:
    cols = list(marker_source_df.columns)
    name_col = next((c for c in cols if c in ["name", "이름", "장소", "장소명"]), None)
    dong_col = next((c for c in cols if c in ["dong", "동", "행정동", "행정동명"]), None)
    type_col = next((c for c in cols if c in ["type", "분류", "카테고리"]), None)

    if dong_col is None:
        raise ValueError("마커 데이터에 동 컬럼이 필요합니다. (예: dong 또는 동)")

    work = marker_source_df.copy()
    if name_col is None:
        work["__name__"] = [f"지점{i+1}" for i in range(len(work))]
        name_col = "__name__"
    if type_col is None:
        work["__type__"] = "기타"
        type_col = "__type__"

    work["__dong_key__"] = work[dong_col].astype(str).map(normalize_dong_name)
    work["__coord__"] = work["__dong_key__"].map(dong_centroid_map)
    out = work[work["__coord__"].notna()].copy()
    if out.empty:
        return pd.DataFrame(columns=["name", "type", "dong", "lon", "lat"])

    out["lon"] = out["__coord__"].map(lambda p: p[0])
    out["lat"] = out["__coord__"].map(lambda p: p[1])
    return out.rename(
        columns={
            name_col: "name",
            type_col: "type",
            dong_col: "dong",
        }
    )[["name", "type", "dong", "lon", "lat"]]


def build_marker_from_text_input(
    raw_text: str,
    dong_centroid_map: Dict[str, tuple[float, float]],
) -> pd.DataFrame:
    lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
    if not lines:
        return pd.DataFrame(columns=["name", "type", "dong", "lon", "lat"])

    rows = []
    for idx, dong in enumerate(lines, start=1):
        coord = None
        for key in build_dong_aliases(dong):
            coord = dong_centroid_map.get(key)
            if coord is not None:
                break
        # 보정 매칭: 성수동 -> 성수1가1동/성수2가3동 등 세부 행정동으로 매칭
        if coord is None:
            base = normalize_dong_name(dong)
            stem = base[:-1] if base.endswith("동") and len(base) > 1 else base
            if stem:
                candidate_keys = [k for k in dong_centroid_map.keys() if k.startswith(stem)]
                if candidate_keys:
                    coord = dong_centroid_map[candidate_keys[0]]
        if coord is None:
            continue
        rows.append(
            {
                "name": f"지점{idx}",
                "type": "사용자입력",
                "dong": dong,
                "lon": coord[0],
                "lat": coord[1],
            }
        )
    return pd.DataFrame(rows, columns=["name", "type", "dong", "lon", "lat"])


def draw_static_choropleth(map_geojson: dict) -> plt.Figure:
    fig, ax = plt.subplots(figsize=(10.5, 7.2), dpi=120)
    fig.patch.set_facecolor(COLORS["page_bg"])
    ax.set_facecolor(COLORS["page_bg"])

    for feature in map_geojson.get("features", []):
        props = feature.get("properties", {})
        district_name = props.get("sggnm")
        fill_rgb = props.get("fill_rgb", [220, 220, 220])
        fill = tuple(v / 255 for v in fill_rgb)

        geom = shape(feature["geometry"])
        polygons = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
        for poly in polygons:
            x, y = poly.exterior.xy
            ax.fill(x, y, facecolor=fill, edgecolor="#FFFFFF", linewidth=1.25, zorder=1)

        if district_name:
            rep = geom.representative_point()
            t = ax.text(
                rep.x,
                rep.y,
                district_name,
                ha="center",
                va="center",
                fontsize=10.5,
                fontweight="bold",
                color=COLORS["text_main"],
                zorder=3,
            )
            t.set_path_effects([pe.withStroke(linewidth=2.6, foreground="white")])

    ax.set_aspect("equal")
    ax.axis("off")
    fig.tight_layout(pad=0)
    return fig


def main() -> None:
    configure_matplotlib_korean_font()
    st.set_page_config(page_title="서울 혼삶 지도 대시보드", layout="wide")
    ac = COLORS["accent"]
    st.markdown(
        f"""
        <style>
            .stApp {{
                background: linear-gradient(180deg, {COLORS["page_bg"]} 0%, #E8EDF4 100%);
                color: {COLORS["text_main"]};
                font-family: {FONT_FAMILY};
                --primary-color: {ac} !important;
            }}
            h1, h2, h3, h4 {{
                color: {COLORS["text_main"]};
                font-weight: 700;
                letter-spacing: -0.02em;
            }}
            :root {{
                --primary-color: {ac} !important;
            }}
            section[data-testid="stSidebar"] {{
                --primary-color: {ac};
                background: linear-gradient(180deg, {COLORS["sidebar_bg"]} 0%, #F3F5FA 100%);
                border-right: 1px solid {COLORS["border_soft"]};
                box-shadow: 2px 0 24px rgba(21, 34, 56, 0.04);
            }}
            section[data-testid="stSidebar"] .block-container {{
                padding-top: 1.35rem;
            }}
            section[data-testid="stSidebar"] h1,
            section[data-testid="stSidebar"] h2,
            section[data-testid="stSidebar"] h3 {{
                font-size: 1rem;
                letter-spacing: -0.01em;
                color: {COLORS["text_main"]};
                font-weight: 700;
                margin-bottom: 0.5rem;
                padding-bottom: 0.35rem;
                border-bottom: 2px solid {COLORS["accent"]};
                display: inline-block;
            }}
            .block-container {{
                padding-top: 2.2rem;
                max-width: 92rem;
            }}
            div[data-testid="stMetric"] {{
                background: {COLORS["panel_bg"]};
                border: 1px solid {COLORS["border_soft"]};
                border-radius: 12px;
                padding: 1rem 1.15rem;
                box-shadow: 0 2px 12px rgba(21, 34, 56, 0.05);
            }}
            div[data-testid="stMetricLabel"] {{
                color: {COLORS["text_sub"]};
                font-weight: 600;
                font-size: 0.82rem;
                letter-spacing: 0.02em;
            }}
            div[data-testid="stMetricValue"] {{
                color: {COLORS["text_main"]};
                font-weight: 800 !important;
                letter-spacing: -0.02em;
            }}
            div[data-testid="stMetricDelta"] svg {{
                display: none;
            }}
            [data-testid="stSidebar"] [data-baseweb="tag"] {{
                background-color: {COLORS["chip_bg"]} !important;
                border-color: {COLORS["border"]} !important;
                color: {COLORS["chip_text"]} !important;
            }}
            [data-testid="stSidebar"] [data-baseweb="tag"] > span {{
                color: {COLORS["chip_text"]} !important;
            }}
            [data-testid="stSidebar"] [data-baseweb="tag"] svg {{
                fill: {COLORS["chip_text"]} !important;
                color: {COLORS["chip_text"]} !important;
            }}
            section[data-testid="stSidebar"] div[data-baseweb="select"] > div {{
                background-color: {COLORS["panel_bg"]} !important;
                border-radius: 8px !important;
                border: 1px solid {COLORS["border"]} !important;
            }}
            section[data-testid="stSidebar"] div[data-baseweb="slider"] div[role="slider"] {{
                background-color: {ac} !important;
                border-color: {ac} !important;
            }}
            section[data-testid="stSidebar"] div[data-baseweb="slider"] div[data-testid="stTickBarMin"] {{
                background-color: {ac} !important;
            }}
            section[data-testid="stSidebar"] div[data-baseweb="slider"] div[data-testid="stTickBarMax"] {{
                background-color: #CBD5E1 !important;
            }}
            section[data-testid="stSidebar"] div[data-baseweb="slider"] span {{
                color: {COLORS["text_main"]} !important;
            }}
            section[data-testid="stSidebar"] div[data-baseweb="slider"] p {{
                color: {COLORS["text_main"]} !important;
            }}
            div[data-testid="stVerticalBlockBorderWrapper"] {{
                background-color: {COLORS["panel_bg"]};
                border-radius: 14px;
                border: 1px solid {COLORS["border_soft"]};
                box-shadow: 0 4px 20px rgba(21, 34, 56, 0.06);
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) {{
                gap: 1rem;
                align-items: stretch !important;
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div[data-testid="column"] {{
                display: flex !important;
                flex-direction: column !important;
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div[data-testid="column"] > div:first-child {{
                flex: 1 1 auto !important;
                display: flex !important;
                flex-direction: column !important;
                min-height: 100% !important;
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div[data-testid="column"] div[data-testid="stMetric"] {{
                flex: 1 1 auto !important;
                height: 100% !important;
                min-height: 100% !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                box-sizing: border-box !important;
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div:nth-child(2),
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div:nth-child(3) {{
                border-left: none;
                padding-left: 0;
                margin-left: 0;
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div[data-testid="column"]:nth-child(3) div[data-testid="stMetricDelta"] {{
                background: {COLORS["accent_soft"]} !important;
                color: {COLORS["accent"]} !important;
                border: 1px solid rgba(27, 79, 114, 0.14) !important;
                border-radius: 999px !important;
                padding: 0.22rem 0.65rem !important;
                font-weight: 600 !important;
                font-size: 0.82rem !important;
                width: fit-content !important;
                margin-top: 0.35rem !important;
            }}
            div[data-testid="stHorizontalBlock"]:has(div[data-testid="stMetric"]) > div[data-testid="column"]:nth-child(3) div[data-testid="stMetricDelta"] p {{
                color: {COLORS["accent"]} !important;
                margin: 0 !important;
            }}
            .gov-header-bar {{
                height: 4px;
                border-radius: 4px;
                background: linear-gradient(90deg, {ac} 0%, #2980B9 55%, #5DADE2 100%);
                margin-bottom: 1.25rem;
            }}
            .gov-summary-strip {{
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                row-gap: 0.35rem;
                column-gap: 0;
                position: sticky;
                top: 0.35rem;
                z-index: 1000;
                margin: 0 0 1.15rem 0;
                padding: 0.68rem 1.05rem;
                background: rgba(255, 255, 255, 0.94);
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                border: 1px solid {COLORS["border_soft"]};
                border-radius: 12px;
                box-shadow: 0 4px 20px rgba(21, 34, 56, 0.07);
                font-size: 0.875rem;
                color: {COLORS["text_main"]};
                line-height: 1.55;
                letter-spacing: -0.01em;
            }}
            .gov-summary-strip .gov-sum-label {{
                font-weight: 700;
                color: {COLORS["accent"]};
                margin-right: 0.28rem;
            }}
            .gov-summary-strip .gov-sum-sep {{
                color: {COLORS["border"]};
                margin: 0 0.55rem;
                font-weight: 400;
                user-select: none;
            }}
            .gov-summary-strip--after-kpi {{
                margin-top: 0.85rem !important;
                margin-bottom: 0.35rem !important;
            }}
            div[data-testid="column"] {{
                min-width: 0;
            }}
        </style>
        """,
        unsafe_allow_html=True,
    )

    base_dir = Path(__file__).parent
    df = load_data(str(base_dir))

    st.markdown(
        f"""
        <div class="gov-header-bar"></div>
        <div style="margin-bottom:1.5rem;">
            <p style="margin:0 0 0.35rem 0;font-size:0.78rem;font-weight:600;letter-spacing:0.12em;
                text-transform:uppercase;color:{COLORS["text_sub"]};">서울시 빅데이터 분석 · 혼삶 지표</p>
            <h1 style="margin:0;font-size:1.85rem;line-height:1.25;color:{COLORS["text_main"]};
                font-weight:800;letter-spacing:-0.03em;">서울 혼삶 지도 대시보드</h1>
            <p style="margin:0.45rem 0 0 0;font-size:0.95rem;color:{COLORS["text_sub"]};line-height:1.45;
                opacity:0.92;">서울 1인가구 정착 지원</p>
            <p style="margin:0.65rem 0 0 0;font-size:0.95rem;color:{COLORS["text_sub"]};line-height:1.5;">
                <span style="font-weight:600;color:{COLORS["accent"]};">팀 알뜰살뜰</span>
                <span style="opacity:0.85;"> · 이광은, 이용민, 우승범, 권민수</span>
            </p>
        </div>
        """,
        unsafe_allow_html=True,
    )

    category_options = {
        "주거": "housing",
        "복지": "welfare",
        "문화": "culture",
        "교통": "transport",
    }

    st.sidebar.header("분석 설정")
    selected_labels = st.sidebar.multiselect(
        "항목 선택",
        options=list(category_options.keys()),
        default=list(category_options.keys()),
    )
    if not selected_labels:
        st.warning("최소 1개 항목을 선택해 주세요.")
        st.stop()

    selected_keys = [category_options[label] for label in selected_labels]

    st.sidebar.subheader("가중치 조절")
    raw_weights: Dict[str, float] = {}
    for label in selected_labels:
        key = category_options[label]
        raw_weights[key] = st.sidebar.slider(
            f"{label} 가중치",
            min_value=0.0,
            max_value=10.0,
            value=0.0,
            step=0.1,
        )

    st.sidebar.subheader("동 단위 마커")
    st.sidebar.caption("기준 마커는 1개만 입력합니다. 입력한 동을 기준으로 거리 기반 교통점수를 반영합니다.")
    marker_text = st.sidebar.text_input(
        "기준 마커 동명 입력 (1개)",
        placeholder="예: 성수동2가",
        key=MARKER_DONG_INPUT_KEY,
    )
    show_markers = st.sidebar.checkbox("마커 표시", value=True)
    distance_weight_pct = st.sidebar.slider(
        "교통 점수 거리 반영(%)",
        min_value=0,
        max_value=100,
        value=0,
        step=5,
        help="기준 마커를 입력했을 때만 적용됩니다. 값이 클수록 가까운 구의 교통 점수가 더 높게 반영됩니다.",
    )

    geojson_path = base_dir / "hangjeongdong_서울특별시.geojson"
    seoul_geojson = None
    district_geojson = None
    dong_centroid_map: Dict[str, tuple[float, float]] = {}
    district_centroid_map: Dict[str, tuple[float, float]] = {}
    marker_df = pd.DataFrame(columns=["name", "type", "dong", "lon", "lat"])
    selected_marker_df = pd.DataFrame(columns=["name", "type", "dong", "lon", "lat"])
    selected_marker_coord = None
    if geojson_path.exists():
        seoul_geojson = load_geojson(str(geojson_path))
        dong_centroid_map = build_dong_centroid_map(seoul_geojson)
        district_geojson = dissolve_to_district_geojson(seoul_geojson)
        district_centroid_map = build_district_centroid_map(district_geojson)
        marker_df = build_marker_from_text_input(marker_text, dong_centroid_map)
        if marker_text.strip() and marker_df.empty:
            st.sidebar.warning("입력한 동명이 매칭되지 않았습니다. 동명을 확인해 주세요.")
        elif not marker_df.empty:
            marker_df = marker_df.reset_index(drop=True)
            selected_marker_df = marker_df.iloc[[0]].copy()
            selected_marker_coord = (
                float(selected_marker_df.iloc[0]["lon"]),
                float(selected_marker_df.iloc[0]["lat"]),
            )
            _dong_nm = escape(str(selected_marker_df.iloc[0]["dong"]))
            st.sidebar.markdown(
                "<style>"
                "section[data-testid='stSidebar'] div[data-testid='column']:has(.hm-marker-chip-text){"
                "background:rgba(209,250,229,0.98);border:1px solid rgba(16,185,129,0.42);"
                "border-radius:10px 0 0 10px;border-right:none;padding:0!important;}"
                "section[data-testid='stSidebar'] div[data-testid='column']:has(.hm-marker-chip-text) "
                "div[data-testid='stMarkdownContainer']{width:100%;}"
                "section[data-testid='stSidebar'] div[data-testid='column']:has(button[title='기준 마커 삭제']),"
                "section[data-testid='stSidebar'] div[data-testid='column']:has(button[aria-label='기준 마커 삭제']){"
                "background:rgba(209,250,229,0.98);border:1px solid rgba(16,185,129,0.42);"
                "border-radius:0 10px 10px 0;border-left:1px solid rgba(16,185,129,0.28)!important;"
                "display:flex!important;align-items:center!important;justify-content:center!important;"
                "padding:0.2rem 0.45rem!important;min-width:3rem!important;}"
                "section[data-testid='stSidebar'] div[data-testid='column']:has(button[title='기준 마커 삭제']) "
                "button,section[data-testid='stSidebar'] div[data-testid='column']:has(button[aria-label='기준 마커 삭제']) "
                "button{padding:0.35rem 0.65rem!important;min-width:2.5rem!important;"
                "background:transparent!important;border:none!important;box-shadow:none!important;"
                "color:#065f46!important;font-size:1.15rem!important;line-height:1!important;}"
                "section[data-testid='stSidebar'] div[data-testid='column']:has(button[title='기준 마커 삭제']) "
                "button:hover,section[data-testid='stSidebar'] div[data-testid='column']:has(button[aria-label='기준 마커 삭제']) "
                "button:hover{background:rgba(16,185,129,0.18)!important;}"
                "</style>",
                unsafe_allow_html=True,
            )
            _chip_l, _chip_r = st.sidebar.columns([7, 2], gap=None, vertical_alignment="center")
            with _chip_l:
                st.markdown(
                    f'<div class="hm-marker-chip-text" style="margin:0;padding:0.55rem 0.75rem;color:#065f46;'
                    f'font-weight:600;font-size:0.92rem;line-height:1.35;">기준 마커: {_dong_nm}</div>',
                    unsafe_allow_html=True,
                )
            with _chip_r:
                st.button(
                    "✕",
                    key="heatmap_marker_clear_success_row",
                    help="기준 마커 삭제",
                    on_click=clear_heatmap_marker_dong,
                    use_container_width=False,
                )

    scoring_df = df.copy()
    if selected_marker_coord is not None and district_centroid_map:
        scoring_df = adjust_transport_by_marker_distance(
            scoring_df,
            district_centroid_map,
            selected_marker_coord,
            distance_weight=float(distance_weight_pct) / 100.0,
        )

    result = build_composite_score(scoring_df, selected_keys, raw_weights)

    items_summary = escape(" · ".join(selected_labels))
    if marker_text.strip():
        if not selected_marker_df.empty:
            marker_summary_inner = f"<strong>{escape(str(selected_marker_df.iloc[0]['dong']))}</strong>"
        else:
            marker_summary_inner = (
                f"<span style=\"color:{COLORS['worst']};font-weight:700;\">미매칭</span> "
                f"<span style=\"color:{COLORS['text_sub']};\">({escape(marker_text.strip())})</span>"
            )
    else:
        marker_summary_inner = (
            f"<span style=\"color:{COLORS['text_sub']};font-weight:600;\">미입력</span>"
            f" <span style=\"color:{COLORS['text_sub']};opacity:0.85;font-size:0.82rem;\">"
            f"(교통 거리반영은 기준지 입력 시 적용)</span>"
        )
    map_marker_label = "표시" if show_markers else "숨김"

    st.markdown(
        """
        <style>
        div[data-testid="stTabs"] button[role="tab"],
        div[data-testid="stTabs"] [data-baseweb="tab"] {
            font-size: 1.18rem !important;
            font-weight: 600 !important;
        }
        div[data-testid="stTabs"] button[role="tab"] p,
        div[data-testid="stTabs"] [data-baseweb="tab"] p {
            font-size: 1.18rem !important;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )
    tab_heatmap, tab_scatter, tab_portal = st.tabs(
        ["히트맵 · 순위", "가성비 vs 인프라 산점도", "공공데이터 바로가기"]
    )

    with tab_heatmap:
        top = result.iloc[0]
        bottom = result.iloc[-1]
        avg_score = float(result["composite_score"].mean())
        top_above_avg = float(top["composite_score"] - avg_score)
        bottom_below_avg = float(avg_score - bottom["composite_score"])
        gap = top["composite_score"] - bottom["composite_score"]
        c1, c2, c3 = st.columns(3)
        c1.metric("최종 1위", f"{top['district']}", f"{top_above_avg:.1f}점")
        c2.metric("최종 25위", f"{bottom['district']}", f"-{bottom_below_avg:.1f}점")
        c3.metric(
            "최고 vs 최저 격차",
            f"{gap:.1f}점",
            delta=f"평균 {avg_score:.1f}점",
            delta_color="off",
        )

        st.markdown(
            f"""
            <div class="gov-summary-strip gov-summary-strip--after-kpi" role="status" aria-label="현재 분석 설정 요약">
                <span class="gov-sum-label">반영 항목</span>{items_summary}
                <span class="gov-sum-sep">|</span>
                <span class="gov-sum-label">기준지</span>{marker_summary_inner}
                <span class="gov-sum-sep">|</span>
                <span class="gov-sum-label">교통 거리반영</span>{distance_weight_pct}%
                <span class="gov-sum-sep">|</span>
                <span class="gov-sum-label">지도 마커</span>{map_marker_label}
            </div>
            """,
            unsafe_allow_html=True,
        )

        st.markdown("---")
        r1, r2 = st.columns(2)
        top_rows = [
            (int(row["rank"]), str(row["district"]), float(row["composite_score"]))
            for _, row in result.head(3).iterrows()
        ]
        bottom_rows = [
            (int(row["rank"]), str(row["district"]), float(row["composite_score"]))
            for _, row in result.tail(3).sort_values("rank", ascending=False).iterrows()
        ]
        with r1:
            st.markdown(
                html_top3_summary_panel(
                    eyebrow="상위 지역",
                    title="종합지수 최고 TOP 3",
                    accent_dark=COLORS["best"],
                    accent_mid="#2DD4BF",
                    eyebrow_bg="rgba(15, 118, 110, 0.09)",
                    eyebrow_border="rgba(15, 118, 110, 0.16)",
                    rank_badge_bg="rgba(204, 251, 241, 0.85)",
                    rows=top_rows,
                ),
                unsafe_allow_html=True,
            )
        with r2:
            st.markdown(
                html_top3_summary_panel(
                    eyebrow="열위 지역",
                    title="종합지수 최저 TOP 3",
                    accent_dark=COLORS["worst"],
                    accent_mid="#F87171",
                    eyebrow_bg="rgba(197, 48, 48, 0.07)",
                    eyebrow_border="rgba(197, 48, 48, 0.14)",
                    rank_badge_bg="rgba(254, 226, 226, 0.92)",
                    rows=bottom_rows,
                ),
                unsafe_allow_html=True,
            )

        st.markdown(
            f"<h3 style='margin:1.15rem 0 0.9rem 0;font-size:1.48rem;font-weight:700;color:{COLORS['text_main']};"
            f"letter-spacing:-0.02em;line-height:1.28;"
            f"border-left:6px solid {COLORS['accent']};padding-left:0.9rem;'>구별 종합 점수 히트맵</h3>",
            unsafe_allow_html=True,
        )
        engine_choice = st.radio(
            "",
            options=["1", "2"],
            format_func=lambda x: "1 (Plotly)" if x == "1" else "2 (Folium)",
            horizontal=True,
            label_visibility="collapsed",
        )
        if seoul_geojson is None or district_geojson is None:
            st.error("GeoJSON 파일을 찾을 수 없습니다: hangjeongdong_서울특별시.geojson")
        else:
            score_map = dict(zip(result["district"], result["composite_score"]))
            housing_map = dict(zip(result["district"], result["housing_score"]))
            welfare_map = dict(zip(result["district"], result["welfare_score"]))
            culture_map = dict(zip(result["district"], result["culture_score"]))
            transport_map = dict(zip(result["district"], result["transport_score"]))
            map_geojson = build_map_geojson(
                district_geojson,
                score_map,
                housing_map,
                welfare_map,
                culture_map,
                transport_map,
            )

            geoms = [shape(f["geometry"]) for f in map_geojson.get("features", []) if f.get("geometry")]
            merged = unary_union(geoms)
            minx, miny, maxx, maxy = merged.bounds
            center_lon = (minx + maxx) / 2.0
            center_lat = (miny + maxy) / 2.0

            if engine_choice == "1":
                district_order = [f["properties"]["sggnm"] for f in map_geojson["features"]]
                district_df = result.set_index("district").reindex(district_order).reset_index()
                fig = go.Figure(
                    go.Choroplethmapbox(
                        geojson=map_geojson,
                        locations=district_df["district"],
                        z=district_df["composite_score"],
                        featureidkey="properties.sggnm",
                        colorscale=[
                            [0.00, RAMP[4]],
                            [0.25, RAMP[3]],
                            [0.50, RAMP[2]],
                            [0.75, RAMP[1]],
                            [1.00, RAMP[0]],
                        ],
                        marker_line_color="#94A3B8",
                        marker_line_width=1.0,
                        customdata=np.stack(
                            [
                                district_df["housing_score"],
                                district_df["welfare_score"],
                                district_df["culture_score"],
                                district_df["transport_score"],
                            ],
                            axis=-1,
                        ),
                        hovertemplate=(
                            "<b>%{location}</b><br>"
                            "총점: <b>%{z:.2f}</b><br>"
                            "주거: %{customdata[0]:.2f}<br>"
                            "복지: %{customdata[1]:.2f}<br>"
                            "문화: %{customdata[2]:.2f}<br>"
                            "교통: %{customdata[3]:.2f}<extra></extra>"
                        ),
                        showscale=False,
                    )
                )

                label_data = build_label_points(map_geojson)
                fig.add_trace(
                    go.Scattermapbox(
                        lon=[d["position"][0] for d in label_data],
                        lat=[d["position"][1] for d in label_data],
                        text=[d["district"] for d in label_data],
                        mode="text",
                        textfont=dict(
                            family="Malgun Gothic, Noto Sans KR, Noto Sans CJK KR, Arial",
                            size=13,
                            color=COLORS["text_main"],
                        ),
                        textposition="middle center",
                        hoverinfo="skip",
                        showlegend=False,
                    )
                )

                if not selected_marker_df.empty and show_markers:
                    lons_outer: List[float | None] = []
                    lats_outer: List[float | None] = []
                    lons_inner: List[float | None] = []
                    lats_inner: List[float | None] = []
                    for _, row in selected_marker_df.iterrows():
                        tri_lon_o, tri_lat_o = build_inverted_triangle(float(row["lon"]), float(row["lat"]), size_deg=0.0068)
                        tri_lon_i, tri_lat_i = build_inverted_triangle(float(row["lon"]), float(row["lat"]), size_deg=0.0052)
                        lons_outer.extend(tri_lon_o + [None])
                        lats_outer.extend(tri_lat_o + [None])
                        lons_inner.extend(tri_lon_i + [None])
                        lats_inner.extend(tri_lat_i + [None])

                    fig.add_trace(
                        go.Scattermapbox(
                            lon=lons_outer,
                            lat=lats_outer,
                            mode="lines",
                            fill="toself",
                            line=dict(width=0, color="#FFFFFF"),
                            fillcolor="#FFFFFF",
                            hoverinfo="skip",
                            showlegend=False,
                        )
                    )
                    fig.add_trace(
                        go.Scattermapbox(
                            lon=lons_inner,
                            lat=lats_inner,
                            mode="lines",
                            fill="toself",
                            line=dict(width=0, color=COLORS["accent"]),
                            fillcolor=COLORS["accent"],
                            hoverinfo="skip",
                            showlegend=False,
                        )
                    )
                    # hover 전용 투명 포인트
                    fig.add_trace(
                        go.Scattermapbox(
                            lon=selected_marker_df["lon"],
                            lat=selected_marker_df["lat"],
                            mode="markers",
                            marker=dict(size=2, color="rgba(0,0,0,0)"),
                            hovertext=selected_marker_df["name"],
                            customdata=np.stack([selected_marker_df["dong"], selected_marker_df["type"]], axis=-1),
                            hovertemplate=(
                                "<b>%{hovertext}</b><br>"
                                "동: %{customdata[0]}<br>"
                                "분류: %{customdata[1]}<extra></extra>"
                            ),
                            name="마커",
                            showlegend=False,
                        )
                    )
                    st.sidebar.info("선택한 기준 마커 1개가 표시됩니다.")
                elif not selected_marker_df.empty and not show_markers:
                    st.sidebar.info("전체 마커 표시가 꺼져 있습니다.")

                fig.update_layout(
                    height=HEATMAP_MAP_VIEW_HEIGHT_PX,
                    autosize=False,
                    margin=dict(l=0, r=0, t=0, b=0),
                    paper_bgcolor=COLORS["page_bg"],
                    plot_bgcolor=COLORS["page_bg"],
                    mapbox=dict(style="carto-positron", center=dict(lon=center_lon, lat=center_lat), zoom=10.25),
                )
                st.plotly_chart(
                    fig,
                    use_container_width=True,
                    config={
                        # Folium 과 상단 여백 맞춤(히트맵은 스크롤 줌만 유지)
                        "displayModeBar": False,
                        "displaylogo": False,
                        "scrollZoom": True,
                    },
                )
            else:
                # Plotly와 동일 fill_rgb. Leaflet: LayerControl 은 모든 타일·오버레이 추가 **후** 마지막에 두어야 코로플레스가 보임.
                _voyager_url = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
                _attr_osm_carto = (
                    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> '
                    '&copy; <a href="https://carto.com/">CARTO</a>'
                )
                fmap = folium.Map(
                    location=[center_lat, center_lon],
                    zoom_start=10.6,
                    tiles=None,
                    control_scale=True,
                    zoom_control=True,
                    width="100%",
                    height=f"{HEATMAP_MAP_VIEW_HEIGHT_PX}px",
                )
                # Branca Figure 기본 height=None 이면 _repr_html_ 이 padding-bottom:60% 박스를 씌움 → Streamlit iframe 안에 회색 빈 띠만 커짐(범례와 무관).
                # 루트 Figure 에 픽셀 높이를 주면 단일 iframe 만 나와 지도·범례 간격이 Plotly 와 비슷해짐.
                _folium_root = fmap.get_root()
                _folium_root.width = "100%"
                _folium_root.height = f"{HEATMAP_MAP_VIEW_HEIGHT_PX}px"
                folium.TileLayer(
                    tiles=_voyager_url,
                    attr=_attr_osm_carto,
                    name="도로·지명 (Voyager)",
                    max_zoom=19,
                ).add_to(fmap)
                folium.TileLayer(
                    tiles="OpenStreetMap",
                    name="OpenStreetMap",
                    max_zoom=19,
                ).add_to(fmap)

                gj_folium = _geojson_props_for_folium_tooltip(map_geojson)

                def _style_fn(feature: dict) -> dict:
                    props = feature.get("properties", {})
                    rgb = props.get("fill_rgb", [220, 220, 220])
                    fill_hex = "#{:02x}{:02x}{:02x}".format(int(rgb[0]), int(rgb[1]), int(rgb[2]))
                    return {
                        "fillColor": fill_hex,
                        "color": "#94A3B8",
                        "weight": 1.1,
                        "opacity": 1.0,
                        "fillOpacity": FOLIUM_DISTRICT_FILL_OPACITY,
                    }

                folium.GeoJson(
                    gj_folium,
                    style_function=_style_fn,
                    tooltip=folium.GeoJsonTooltip(
                        fields=["sggnm", "composite_score", "housing_score", "welfare_score", "culture_score", "transport_score"],
                        aliases=["자치구", "총점", "주거", "복지", "문화", "교통"],
                        sticky=False,
                        labels=True,
                    ),
                ).add_to(fmap)

                label_data = build_label_points(map_geojson)
                for d in label_data:
                    folium.Marker(
                        location=[d["position"][1], d["position"][0]],
                        icon=folium.DivIcon(
                            html=(
                                "<div style='font-size:12px;font-weight:800;color:#152238;"
                                "white-space:nowrap;writing-mode:horizontal-tb;text-orientation:mixed;"
                                "text-shadow:0 0 4px #fff,0 0 8px #fff,-1px -1px 0 #fff,1px -1px 0 #fff,"
                                "-1px 1px 0 #fff,1px 1px 0 #fff;'>"
                                f"{d['district']}</div>"
                            )
                        ),
                    ).add_to(fmap)

                if not selected_marker_df.empty and show_markers:
                    row = selected_marker_df.iloc[0]
                    folium.Marker(
                        location=[float(row["lat"]), float(row["lon"])],
                        tooltip=f"{row['name']} / {row['dong']}",
                        icon=folium.Icon(color="blue", icon="map-marker", prefix="fa"),
                    ).add_to(fmap)
                    st.sidebar.info("선택한 기준 마커 1개가 표시됩니다.")
                elif not selected_marker_df.empty and not show_markers:
                    st.sidebar.info("전체 마커 표시가 꺼져 있습니다.")

                folium.LayerControl(position="bottomright", collapsed=True).add_to(fmap)

                folium_html = fmap._repr_html_()
                # iframe 높이(부모 100%) 안에서만 레이아웃 — 고정 px 로 html 높이 잡으면 아래 회색 빈칸·스크롤 유발될 수 있음
                _folium_viewport_css = (
                    "<style>"
                    "html,body{margin:0!important;padding:0!important;width:100%!important;height:100%!important;"
                    "overflow:hidden!important;box-sizing:border-box!important;}"
                    "body{display:flex!important;flex-direction:column!important;min-height:0!important;}"
                    ".folium-map{flex:1 1 auto!important;display:flex!important;flex-direction:column!important;"
                    "width:100%!important;min-height:0!important;margin:0!important;padding:0!important;"
                    "line-height:0!important;overflow:hidden!important;}"
                    ".folium-map>div{flex:1 1 auto!important;min-height:0!important;height:100%!important;"
                    "display:flex!important;flex-direction:column!important;}"
                    ".leaflet-container{flex:1 1 auto!important;width:100%!important;height:100%!important;"
                    "min-height:0!important;overflow:hidden!important;border-radius:14px;"
                    "box-shadow:0 10px 40px rgba(21,34,56,0.14);"
                    "font-family:'Noto Sans KR','Malgun Gothic',sans-serif;}"
                    ".leaflet-top.leaflet-left {left:auto !important;right:10px !important;}"
                    ".leaflet-control-zoom {margin-right:0 !important;border-radius:10px !important;overflow:hidden;}"
                    ".leaflet-control-layers {border-radius:10px !important;}"
                    "</style>"
                )
                # viewport CSS 를 앞에 붙인 뒤에는 첫 </style> 로 replace 하면 안 됨(우리 블록을 가리킴). 보조 규칙은 위 블록에 통합함.
                folium_html = _folium_viewport_css + folium_html
                components.html(folium_html, height=HEATMAP_MAP_VIEW_HEIGHT_PX, scrolling=False)

        _hm_h = HEATMAP_MAP_VIEW_HEIGHT_PX
        _pull = HEATMAP_LEGEND_AFTER_MAP_PULLUP_PX
        _legend_mt = HEATMAP_LEGEND_MARGIN_TOP_PX - _pull
        _p_bg = COLORS["panel_bg"]
        _p_bd = COLORS["border_soft"]
        _p_sub = COLORS["text_sub"]
        # 간격: PULLUP 은 범례 margin-top 에 직접 반영(값 올리면 범례가 위로 붙음). iframe margin 만으로는 flex gap 이 안 줄 때가 많음.
        # 스타일 단독 st.html 은 이벤트 컨테이너로 가 전역 CSS 가 무시될 수 있어 _HEATMAP_STYLE_ANCHOR 로 메인 DOM 유도.
        st.html(
            f"<style>"
            f"div[data-testid='stPlotlyChart']{{margin:0 0 -{_pull}px 0!important;}}"
            f"[data-testid='stIFrame']{{"
            f"height:{_hm_h}px!important;max-height:{_hm_h}px!important;min-height:{_hm_h}px!important;"
            f"display:block!important;overflow:hidden!important;width:100%!important;"
            f"margin:0 0 -{_pull}px 0!important;padding:0!important;line-height:0!important;"
            f"flex-grow:0!important;vertical-align:top!important;border:none!important;}}"
            f"iframe[title='streamlit.components.v1.html']{{"
            f"height:{_hm_h}px!important;max-height:{_hm_h}px!important;width:100%!important;"
            f"display:block!important;margin:0!important;padding:0!important;border:0!important;}}"
            f"</style>"
            f"{_HEATMAP_STYLE_ANCHOR}"
        )
        st.html(
            f'<div class="heatmap-legend-strip" style="margin-top:{_legend_mt}px;padding:1rem 1.1rem;'
            f"background:{_p_bg};border:1px solid {_p_bd};border-radius:12px;"
            f'box-shadow:0 2px 14px rgba(21,34,56,0.05);">'
            f'<p style="margin:0 0 0.5rem 0;font-size:0.72rem;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;'
            f'color:{_p_sub};">구간별 해석</p>'
            f'<div style="height:16px;border-radius:8px;background:linear-gradient(90deg, {RAMP[0]}, {RAMP[1]}, {RAMP[2]}, {RAMP[3]}, {RAMP[4]});"></div>'
            f'<div style="display:flex;justify-content:space-between;font-size:11.5px;color:{_p_sub};margin-top:8px;font-weight:500;">'
            f"<span>우수</span><span>중간</span><span>열위</span>"
            f"</div></div>"
        )

        st.markdown("<div style='height:0.9rem;'></div>", unsafe_allow_html=True)
        with st.container(border=True):
            st.markdown(
                f"<h3 style='margin:0 0 0.9rem 0;font-size:1.48rem;font-weight:700;color:{COLORS['text_main']};"
                f"letter-spacing:-0.02em;line-height:1.28;"
                f"border-left:6px solid {COLORS['accent']};padding-left:0.9rem;'>상위·하위 10개 자치구 상세 비교</h3>",
                unsafe_allow_html=True,
            )
            _detail_rename = {
                "rank": "순위",
                "district": "자치구",
                "composite_score": "종합점수",
                "housing_score": "주거",
                "welfare_score": "복지",
                "culture_score": "문화",
                "transport_score": "교통",
            }
            _detail_cols = list(_detail_rename.keys())
            _score_cols_ko = ["종합점수", "주거", "복지", "문화", "교통"]
            top10_df = result[_detail_cols].head(10).rename(columns=_detail_rename)
            bottom10_df = (
                result[_detail_cols].tail(10).sort_values("rank", ascending=False).rename(columns=_detail_rename)
            )

            def style_detail_rank_table(df_in: pd.DataFrame) -> "pd.io.formats.style.Styler":
                fmt = {c: "{:.1f}" for c in _score_cols_ko}
                _txt = COLORS["text_main"]
                _alpha = DETAIL_TABLE_RAMP_BG_ALPHA

                def _score_cells_ramp(col: pd.Series) -> list[str]:
                    out: list[str] = []
                    for v in col:
                        if pd.isna(v):
                            out.append("")
                        else:
                            bg = heatmap_ramp_cell_background_rgba(float(v), alpha=_alpha)
                            out.append(f"background-color: {bg}")
                    return out

                return (
                    df_in.style.format(fmt)
                    .apply(_score_cells_ramp, subset=_score_cols_ko)
                    .set_properties(**{"text-align": "center"})
                    .set_properties(subset=["자치구"], **{"text-align": "left", "font-weight": "600"})
                    .set_properties(subset=["순위"], **{"font-weight": "700"})
                    .set_properties(subset=_score_cols_ko, **{"color": _txt})
                    .set_properties(subset=["종합점수"], **{"font-weight": "800"})
                    .set_table_styles(
                        [
                            {"selector": "th", "props": [("text-align", "center"), ("font-weight", "700")]},
                            {
                                "selector": "thead th:nth-child(3)",
                                "props": [("font-weight", "900")],
                            },
                        ]
                    )
                )

            left, right = st.columns(2)
            with left:
                st.caption("종합 순위 상위 10개 자치구")
                st.dataframe(style_detail_rank_table(top10_df), use_container_width=True, hide_index=True)
            with right:
                st.caption("종합 순위 하위 10개 자치구")
                st.dataframe(style_detail_rank_table(bottom10_df), use_container_width=True, hide_index=True)
        render_expander_heatmap_calculations(distance_weight_pct)
        st.caption("데이터는 파트별_순위_점수_최종.csv 단일 파일 기준으로 계산합니다.")

    with tab_scatter:
        render_value_infra_scatter_tab(df, base_dir, selected_keys, raw_weights)

    with tab_portal:
        render_public_data_portal_tab(base_dir)


if __name__ == "__main__":
    main()
