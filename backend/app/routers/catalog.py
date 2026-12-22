"""Public Catalog, HIERARCHYID Categories, Facets, PDP, Temporal History & Flash Sales."""

from __future__ import annotations

from fastapi import APIRouter, Query

from ..db import APIError, fetch_dicts, fetch_one_dict, get_conn, run_trace

router = APIRouter(prefix="/api/catalog", tags=["Catalog"])


@router.get("/categories")
def list_categories(includeInactive: bool = False):
    """Return HIERARCHYID category tree ordered depth-first."""
    sql = "SELECT category_id, parent_category_id, category_path.ToString(), GetLevel() FROM Catalog.Category ORDER BY category_path"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            where = "" if includeInactive else "WHERE is_active = 1"
            cur.execute(f"""
                SELECT category_id, parent_category_id, category_name, illustration_img_key,
                       category_path.ToString() AS path,
                       category_path.GetLevel() AS level,
                       is_active
                FROM Catalog.Category
                {where}
                ORDER BY category_path
            """)
            return fetch_dicts(cur)

    return run_trace("List HIERARCHYID Categories", sql, _work)


@router.get("/categories/{category_id}/attributes")
def list_category_attributes(category_id: int):
    """Return inherited CategoryAttribute definitions along the HIERARCHYID ancestor chain."""
    sql = f"SELECT Catalog.CategoryAttribute WHERE @CatPath.IsDescendantOf(anc.category_path) = 1 (category_id={category_id})"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                DECLARE @CatPath HIERARCHYID;
                SELECT @CatPath = category_path FROM Catalog.Category WHERE category_id = ?;
                IF @CatPath IS NULL
                    SELECT CAST(NULL AS INT) AS attribute_id WHERE 1 = 0;
                ELSE
                    SELECT ca.attribute_id, ca.category_id, anc.category_name AS defined_on_category,
                           ca.attribute_code, ca.attribute_name, ca.data_type, ca.unit,
                           ca.allowed_values_json, ca.is_required, ca.is_filterable
                    FROM Catalog.CategoryAttribute ca
                    INNER JOIN Catalog.Category anc ON anc.category_id = ca.category_id
                    WHERE @CatPath.IsDescendantOf(anc.category_path) = 1
                    ORDER BY anc.category_path, ca.attribute_id;
            """, category_id)
            return fetch_dicts(cur)

    return run_trace("Inherited Category Attributes", sql, _work)


@router.get("/provinces")
def list_ship_from_provinces():
    """Return distinct warehouse pickup provinces (covered by UX_ShopAddress_DefaultPickup)."""
    sql = "SELECT DISTINCT region_province FROM Seller.ShopAddress WHERE is_default_pickup = 1"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT DISTINCT region_province
                FROM Seller.ShopAddress
                WHERE is_default_pickup = 1
                ORDER BY region_province
            """)
            return [r[0] for r in cur.fetchall()]

    return run_trace("List Ship-From Provinces", sql, _work)


@router.get("/shipping-methods")
def list_shipping_methods():
    """Return active platform shipping rate cards."""
    sql = "SELECT * FROM Ordering.ShippingMethod WHERE is_active = 1"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT shipping_method_id, carrier_name, service_tier,
                       base_fee, fee_per_kg, max_weight_grams, supports_cod
                FROM Ordering.ShippingMethod
                WHERE is_active = 1
                ORDER BY shipping_method_id
            """)
            return fetch_dicts(cur)

    return run_trace("List Active Shipping Methods", sql, _work)


@router.get("/flash-sales")
def list_active_flash_sales():
    """Return Active FlashSaleCampaigns with Approved FlashSaleItems."""
    sql = "SELECT Promotion.FlashSaleCampaign JOIN Promotion.FlashSaleItem (Active & Approved)"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT campaign_id, campaign_name, start_time, end_time, status
                FROM Promotion.FlashSaleCampaign
                WHERE status = 'Active'
                ORDER BY start_time
            """)
            campaigns = fetch_dicts(cur)

            cur.execute("""
                SELECT fsi.flash_item_id, fsi.campaign_id, fsi.variant_id,
                       p.product_id, p.product_title, p.thumbnail_img_key,
                       s.shop_id, s.shop_name,
                       pv.sku_code, pv.option_summary, pv.base_price, pv.sale_price,
                       fsi.flash_price, fsi.allocated_stock, fsi.sold_count,
                       (fsi.allocated_stock - fsi.sold_count) AS remaining_flash_stock,
                       fsi.limit_per_user, fsi.approval_status
                FROM Promotion.FlashSaleItem fsi
                INNER JOIN Promotion.FlashSaleCampaign fsc ON fsc.campaign_id = fsi.campaign_id
                INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = fsi.variant_id
                INNER JOIN Catalog.Product p ON p.product_id = pv.product_id
                INNER JOIN Seller.Shop s ON s.shop_id = p.shop_id
                WHERE fsc.status = 'Active'
                  AND fsi.approval_status = 'Approved'
                  AND p.status = 'Active'
                  AND pv.is_active = 1
                ORDER BY fsi.campaign_id, fsi.flash_item_id
            """)
            items = fetch_dicts(cur)

            by_camp: dict[int, list] = {}
            for item in items:
                by_camp.setdefault(item["campaign_id"], []).append(item)
            for camp in campaigns:
                camp["items"] = by_camp.get(camp["campaign_id"], [])

            return {"campaigns": campaigns, "items": items}

    return run_trace("List Active Flash Sales", sql, _work)


@router.get("/products")
def search_products(
    categoryId: int | None = None,
    keyword: str | None = None,
    minPrice: float | None = Query(None, ge=0),
    maxPrice: float | None = Query(None, ge=0),
    shipFromProvince: str | None = None,
    sortBy: str = Query("TopSales", pattern="^(TopSales|PriceAsc|PriceDesc|Rating)$"),
    pageNumber: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=50),
):
    """Search active catalog products via Catalog.usp_SearchProducts."""
    sql = (
        f"EXEC Catalog.usp_SearchProducts @CategoryId={categoryId}, "
        f"@Keyword={keyword!r}, @MinPrice={minPrice}, @MaxPrice={maxPrice}, "
        f"@ShipFromProvince={shipFromProvince!r}, @SortBy='{sortBy}', "
        f"@PageNumber={pageNumber}, @PageSize={pageSize}"
    )

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                EXEC Catalog.usp_SearchProducts
                    @CategoryId = ?,
                    @Keyword = ?,
                    @MinPrice = ?,
                    @MaxPrice = ?,
                    @ShipFromProvince = ?,
                    @SortBy = ?,
                    @PageNumber = ?,
                    @PageSize = ?
                """,
                categoryId,
                keyword or None,
                minPrice,
                maxPrice,
                shipFromProvince or None,
                sortBy,
                pageNumber,
                pageSize,
            )
            rows = fetch_dicts(cur)
            if rows:
                pids = [r["product_id"] for r in rows]
                ph = ",".join("?" for _ in pids)
                cur.execute(
                    f"""
                    SELECT p.product_id, s.shop_name, s.shop_slug,
                           MIN(pv.variant_id) AS default_variant_id
                    FROM Catalog.Product p
                    INNER JOIN Seller.Shop s ON s.shop_id = p.shop_id
                    LEFT JOIN Catalog.ProductVariant pv ON pv.product_id = p.product_id AND pv.is_active = 1
                    WHERE p.product_id IN ({ph})
                    GROUP BY p.product_id, s.shop_name, s.shop_slug
                    """,
                    *pids,
                )
                meta_map = {
                    int(r[0]): {"shop_name": r[1], "shop_slug": r[2], "default_variant_id": r[3]}
                    for r in cur.fetchall()
                }
                for row in rows:
                    extra = meta_map.get(row["product_id"], {})
                    row["shop_name"] = extra.get("shop_name")
                    row["shop_slug"] = extra.get("shop_slug")
                    row["default_variant_id"] = extra.get("default_variant_id")
            return rows

    return run_trace("Catalog.usp_SearchProducts", sql, _work)


@router.get("/products/{product_id}")
def get_product_detail(product_id: int):
    """
    Full Product Detail Page (PDP):
    - 1:1 vertical split (Catalog.Product + Catalog.ProductDetail)
    - Multi-axis variation groups, values, and SKU matrix
    - Active flash sale pricing per SKU
    - Temporal table price history (FOR SYSTEM_TIME ALL)
    - Verified buyer reviews & indexed rating summary (WITH NOEXPAND)
    """
    sql = (
        f"SELECT Catalog.Product + ProductDetail + ProductMedia + OptionGroup/Value + "
        f"ProductVariant (FOR SYSTEM_TIME ALL) + Review WHERE product_id={product_id}"
    )

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT p.product_id, p.shop_id, s.shop_name, s.shop_slug,
                       p.category_id, c.category_name, c.category_path.ToString() AS category_path,
                       p.product_title, p.brand, p.thumbnail_img_key,
                       p.min_display_price, p.total_sold_count, p.status,
                       p.created_timestamp, p.updated_timestamp,
                       sa.region_province AS ship_from_province,
                       ISNULL(prs.review_count, 0) AS review_count,
                       CASE WHEN ISNULL(prs.review_count, 0) = 0 THEN NULL
                            ELSE CAST(CAST(prs.rating_sum AS DECIMAL(10,2)) / prs.review_count AS DECIMAL(3,2))
                       END AS avg_rating,
                       pd.rich_description_json, pd.plain_description_text, pd.full_specs_json
                FROM Catalog.Product p
                INNER JOIN Seller.Shop s ON s.shop_id = p.shop_id
                INNER JOIN Catalog.Category c ON c.category_id = p.category_id
                LEFT JOIN Seller.ShopAddress sa ON sa.shop_id = p.shop_id AND sa.is_default_pickup = 1
                LEFT JOIN Catalog.ProductDetail pd ON pd.product_id = p.product_id
                LEFT JOIN Ordering.vw_ProductRatingSummary prs WITH (NOEXPAND) ON prs.product_id = p.product_id
                WHERE p.product_id = ?
            """, product_id)
            product = fetch_one_dict(cur)
            if not product:
                raise APIError(404, f"Product {product_id} not found.")

            cur.execute("""
                SELECT media_id, media_key, media_type, sort_order, is_primary
                FROM Catalog.ProductMedia
                WHERE product_id = ?
                ORDER BY is_primary DESC, sort_order ASC, media_id ASC
            """, product_id)
            media = fetch_dicts(cur)

            cur.execute("""
                SELECT pav.attribute_id, ca.attribute_code, ca.attribute_name,
                       pav.attribute_value, ca.unit, ca.data_type
                FROM Catalog.ProductAttributeValue pav
                INNER JOIN Catalog.CategoryAttribute ca ON ca.attribute_id = pav.attribute_id
                WHERE pav.product_id = ?
                ORDER BY ca.attribute_id
            """, product_id)
            attributes = fetch_dicts(cur)

            cur.execute("""
                SELECT pog.option_group_id, pog.group_name, pog.display_order,
                       pov.option_value_id, pov.value_label, pov.display_order AS value_order
                FROM Catalog.ProductOptionGroup pog
                INNER JOIN Catalog.ProductOptionValue pov ON pov.option_group_id = pog.option_group_id
                WHERE pog.product_id = ?
                ORDER BY pog.display_order, pov.display_order
            """, product_id)
            opt_rows = fetch_dicts(cur)
            axes_map: dict[int, dict] = {}
            for r in opt_rows:
                gid = r["option_group_id"]
                if gid not in axes_map:
                    axes_map[gid] = {
                        "option_group_id": gid,
                        "group_name": r["group_name"],
                        "display_order": r["display_order"],
                        "values": [],
                    }
                axes_map[gid]["values"].append({
                    "option_value_id": r["option_value_id"],
                    "value_label": r["value_label"],
                    "display_order": r["value_order"],
                })
            axes = list(axes_map.values())

            cur.execute("""
                SELECT pv.variant_id, pv.sku_code, pv.option_summary, pv.combination_key,
                       pv.variant_img_key, pv.base_price, pv.sale_price,
                       pv.stock_on_hand, pv.stock_reserved,
                       (pv.stock_on_hand - pv.stock_reserved) AS available_stock,
                       pv.weight_grams, pv.dimensions_cm, pv.is_active,
                       fsi.flash_item_id, fsi.flash_price,
                       fsi.allocated_stock AS flash_allocated_stock,
                       fsi.sold_count AS flash_sold_count,
                       fsi.limit_per_user AS flash_limit_per_user
                FROM Catalog.ProductVariant pv
                OUTER APPLY (
                    SELECT TOP (1) f.flash_item_id, f.flash_price, f.allocated_stock, f.sold_count, f.limit_per_user
                    FROM Promotion.FlashSaleItem f
                    INNER JOIN Promotion.FlashSaleCampaign c ON c.campaign_id = f.campaign_id
                    WHERE f.variant_id = pv.variant_id
                      AND f.approval_status = 'Approved'
                      AND c.status = 'Active'
                      AND SYSDATETIME() BETWEEN c.start_time AND c.end_time
                    ORDER BY f.flash_price ASC
                ) fsi
                WHERE pv.product_id = ?
                ORDER BY pv.variant_id
            """, product_id)
            variants = fetch_dicts(cur)

            if variants:
                vids = [v["variant_id"] for v in variants]
                ph = ",".join("?" for _ in vids)
                cur.execute(
                    f"""
                    SELECT pvo.variant_id, pog.group_name, pov.option_value_id, pov.value_label
                    FROM Catalog.ProductVariantOption pvo
                    INNER JOIN Catalog.ProductOptionValue pov ON pov.option_value_id = pvo.option_value_id
                    INNER JOIN Catalog.ProductOptionGroup pog ON pog.option_group_id = pov.option_group_id
                    WHERE pvo.variant_id IN ({ph})
                    ORDER BY pog.display_order, pov.display_order
                    """,
                    *vids,
                )
                vopt_rows = fetch_dicts(cur)
                vopt_map: dict[int, list] = {}
                for vo in vopt_rows:
                    vopt_map.setdefault(vo["variant_id"], []).append({
                        "group_name": vo["group_name"],
                        "option_value_id": vo["option_value_id"],
                        "value_label": vo["value_label"],
                    })
                for v in variants:
                    v["options"] = vopt_map.get(v["variant_id"], [])

            cur.execute("""
                SELECT variant_id, sku_code, base_price, sale_price, valid_from, valid_to
                FROM Catalog.ProductVariant FOR SYSTEM_TIME ALL
                WHERE product_id = ?
                ORDER BY variant_id, valid_from ASC
            """, product_id)
            price_history = fetch_dicts(cur)

            cur.execute("""
                SELECT r.review_id, r.order_item_id, r.rating, r.comment, r.media_keys_json,
                       r.seller_reply, r.replied_timestamp, r.created_timestamp,
                       pv.sku_code, pv.option_summary, u.user_name AS buyer_name
                FROM Ordering.Review r
                INNER JOIN Ordering.OrderItem oi
                    ON oi.order_item_id = r.order_item_id AND oi.order_timestamp = r.order_timestamp
                INNER JOIN Ordering.SubOrder so
                    ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = so.full_order_id
                INNER JOIN [Identity].[User] u ON u.user_id = fo.buyer_id
                INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = oi.variant_id
                WHERE pv.product_id = ? AND r.is_hidden_by_admin = 0
                ORDER BY r.created_timestamp DESC
            """, product_id)
            reviews = fetch_dicts(cur)

            return {
                "product": product,
                "media": media,
                "attributes": attributes,
                "axes": axes,
                "variants": variants,
                "priceHistory": price_history,
                "reviews": reviews,
            }

    return run_trace("Product Detail Page (1:1 Split + Temporal)", sql, _work)


@router.get("/variants/{variant_id}/price-history")
def get_variant_price_history(variant_id: int):
    """Query System-Versioned Temporal Table history for a specific SKU."""
    sql = f"SELECT sku_code, base_price, sale_price, valid_from, valid_to FROM Catalog.ProductVariant FOR SYSTEM_TIME ALL WHERE variant_id={variant_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT variant_id, sku_code, base_price, sale_price, valid_from, valid_to
                FROM Catalog.ProductVariant FOR SYSTEM_TIME ALL
                WHERE variant_id = ?
                ORDER BY valid_from ASC
            """, variant_id)
            return fetch_dicts(cur)

    return run_trace("Temporal Price History (FOR SYSTEM_TIME ALL)", sql, _work)
