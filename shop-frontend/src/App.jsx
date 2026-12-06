import { useState, useEffect } from "react";

const API_BASE = "http://192.168.1.32:8000";

export default function App() {
  const [activeTab, setActiveTab] = useState("sales");
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [movements, setMovements] = useState([]);
  const [statusMsg, setStatusMsg] = useState("Ready");
  const [loading, setLoading] = useState(false);

  // Sale form state
  const [invoiceNumber, setInvoiceNumber] = useState("INV-101");
  const [salesmanId, setSalesmanId] = useState("1");
  const [customerName, setCustomerName] = useState("Walk-in Customer");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [productId, setProductId] = useState("1");
  const [quantity, setQuantity] = useState("1");

  // Add product form state
  const [sku, setSku] = useState("SHIRT-300");
  const [productName, setProductName] = useState("");
  const [description, setDescription] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("200");
  const [sellingPrice, setSellingPrice] = useState("");
  const [openingStock, setOpeningStock] = useState("6");

  // Edit product state
  const [editingId, setEditingId] = useState(null);
  const [editSku, setEditSku] = useState("");
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPurchasePrice, setEditPurchasePrice] = useState("");
  const [editSellingPrice, setEditSellingPrice] = useState("");

  // Upload & stored photos state
  const [imageProductId, setImageProductId] = useState("1");
  const [uploadedBy, setUploadedBy] = useState("1");
  const [isPrimaryImage, setIsPrimaryImage] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadedPhotos, setUploadedPhotos] = useState([]);

  // Helper / Stock adjust state
  const [helperProductId, setHelperProductId] = useState("1");
  const [helperUserId, setHelperUserId] = useState("1");
  const [helperQtyChange, setHelperQtyChange] = useState("5");
  const [helperNote, setHelperNote] = useState("Helper stock update");

  function formatErrorDetail(detail) {
    if (!detail) return "Validation error (422)";
    if (Array.isArray(detail)) {
      return detail
        .map((d) => `${d.loc ? d.loc.join(".") : "field"}: ${d.msg}`)
        .join(" | ");
    }
    return String(detail);
  }

  function resolveImageUrl(url) {
    if (!url) return "";
    return url.startsWith("http") ? url : `${API_BASE}${url}`;
  }

  async function loadSales() {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/sales`);
      const data = await res.json();
      if (res.ok) {
        setSales(Array.isArray(data) ? data : []);
        setStatusMsg("Sales list loaded.");
      } else {
        setStatusMsg(`Failed to load sales (${res.status})`);
      }
    } catch {
      setStatusMsg("Cannot reach backend on port 8000.");
    } finally {
      setLoading(false);
    }
  }

  async function loadProducts() {
    try {
      const res = await fetch(`${API_BASE}/products`);
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setProducts(data);
        if (data.length > 0) {
          setImageProductId((prev) => prev || String(data[0].id));
          setHelperProductId((prev) => prev || String(data[0].id));
        }
      }
    } catch {
      // ignore background list error
    }
  }

  async function loadMovements() {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/stock/movements`);
      const data = await res.json();
      if (res.ok) {
        setMovements(Array.isArray(data) ? data : []);
        setStatusMsg("Stock movements loaded.");
      } else {
        setStatusMsg(`Failed to load stock (${res.status})`);
      }
    } catch {
      setStatusMsg("Cannot reach backend on port 8000.");
    } finally {
      setLoading(false);
    }
  }

  async function loadProductImages(targetId) {
    const idNum = Number(targetId);
    if (!idNum) return;
    try {
      const res = await fetch(`${API_BASE}/products/${idNum}/images`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const normalized = data.map((item) => ({
            ...item,
            fullUrl: resolveImageUrl(item.image_url),
          }));
          setUploadedPhotos((prev) => {
            const others = prev.filter((p) => Number(p.product_id) !== idNum);
            return [...normalized, ...others];
          });
        }
      }
    } catch {
      // keep locally uploaded photos if GET route is not present
    }
  }

  async function handleCreateSale(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/sales`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoice_number: invoiceNumber,
          salesman_id: Number(salesmanId) || 1,
          customer_name: customerName,
          payment_method: paymentMethod,
          discount: 0.0,
          items: [
            {
              product_id: Number(productId) || 1,
              quantity: Number(quantity) || 1,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Sale error: ${formatErrorDetail(data.detail)}`);
      } else {
        setStatusMsg(`Sale saved! Invoice #${data.invoice_number || invoiceNumber}`);
        loadSales();
        loadProducts();
      }
    } catch {
      setStatusMsg("Error saving sale.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAddProduct(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const uniqueSku = sku.trim() || `SKU-${Date.now().toString().slice(-5)}`;
      const res = await fetch(`${API_BASE}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: uniqueSku,
          name: productName,
          description: description,
          category_id: null,
          purchase_price: Number(purchasePrice) || 0,
          selling_price: Number(sellingPrice) || 0,
          opening_stock: Number(openingStock) || 0,
          low_stock_threshold: 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Product error: ${formatErrorDetail(data.detail)}`);
      } else {
        setStatusMsg(`Product "${data.name}" saved! (ID: ${data.id}, SKU: ${data.sku})`);
        setProductName("");
        setDescription("");
        setSellingPrice("");
        setSku(`SHIRT-${Math.floor(100 + Math.random() * 900)}`);
        loadProducts();
      }
    } catch {
      setStatusMsg("Error saving product.");
    } finally {
      setLoading(false);
    }
  }

  function startEditProduct(p) {
    setEditingId(p.id);
    setEditSku(p.sku || "");
    setEditName(p.name || "");
    setEditDescription(p.description || "");
    setEditPurchasePrice(String(p.purchase_price ?? 0));
    setEditSellingPrice(String(p.selling_price ?? 0));
  }

  function cancelEditProduct() {
    setEditingId(null);
    setEditSku("");
    setEditName("");
    setEditDescription("");
    setEditPurchasePrice("");
    setEditSellingPrice("");
  }

  async function handleUpdateProduct(e, id) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/products/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: editSku,
          name: editName,
          description: editDescription,
          purchase_price: Number(editPurchasePrice) || 0,
          selling_price: Number(editSellingPrice) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Update error: ${formatErrorDetail(data.detail)}`);
      } else {
        setStatusMsg(`Product #${id} ("${data.name}") updated!`);
        cancelEditProduct();
        loadProducts();
      }
    } catch {
      setStatusMsg("Error updating product.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteProduct(id, name) {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/products/${id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Delete error: ${formatErrorDetail(data.detail)}`);
      } else {
        setStatusMsg(`Product "${name || id}" deleted.`);
        if (editingId === id) cancelEditProduct();
        loadProducts();
      }
    } catch {
      setStatusMsg("Error deleting product.");
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadImage(e) {
    e.preventDefault();
    if (!selectedFile) {
      setStatusMsg("Please select an image file first.");
      return;
    }
    const targetId = Number(imageProductId);
    if (!targetId) {
      setStatusMsg("Enter a valid Product ID for image upload.");
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (uploadedBy) formData.append("uploaded_by", String(Number(uploadedBy)));
      formData.append("is_primary", String(Boolean(isPrimaryImage)));

      const res = await fetch(`${API_BASE}/products/${targetId}/images`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Image upload error: ${formatErrorDetail(data.detail)}`);
      } else {
        const fullUrl = resolveImageUrl(data.image_url);
        const newPhoto = {
          id: data.id || Date.now(),
          product_id: data.product_id || targetId,
          uploaded_by: data.uploaded_by ?? (uploadedBy ? Number(uploadedBy) : null),
          image_url: data.image_url,
          fullUrl,
          is_primary: Boolean(data.is_primary ?? isPrimaryImage),
          fileName: selectedFile.name,
        };
        setUploadedPhotos((prev) => [newPhoto, ...prev]);
        setSelectedFile(null);
        setStatusMsg(`Photo uploaded & saved for Product #${targetId}!`);
      }
    } catch {
      setStatusMsg("Error uploading image.");
    } finally {
      setLoading(false);
    }
  }

  function removePhotoFromView(photoId) {
    setUploadedPhotos((prev) => prev.filter((item) => item.id !== photoId));
    setStatusMsg("Photo removed from gallery view.");
  }

  async function handleHelperStockAdjust(e) {
    e.preventDefault();
    const qtyNum = Number(helperQtyChange);
    if (!qtyNum) {
      setStatusMsg("Quantity change cannot be 0.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/stock/adjust`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: Number(helperProductId) || 1,
          user_id: helperUserId ? Number(helperUserId) : null,
          quantity_change: qtyNum,
          movement_type: "helper_update",
          note: helperNote || "Helper stock update",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(`Helper stock error: ${formatErrorDetail(data.detail)}`);
      } else {
        setStatusMsg(
          `Stock updated for Product #${data.product_id}: new stock is ${data.new_stock_quantity}`
        );
        loadProducts();
        loadMovements();
      }
    } catch {
      setStatusMsg("Error updating stock via helper.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === "sales") {
      loadSales();
      loadProducts();
    }
    if (activeTab === "product") loadProducts();
    if (activeTab === "stock") {
      loadMovements();
      loadProducts();
    }
    if (activeTab === "image") {
      loadProducts();
      loadProductImages(imageProductId);
    }
  }, [activeTab]);

  const totalReceived = products.reduce(
    (sum, p) => sum + Number(p.received_qty ?? p.stock_quantity ?? 0),
    0
  );
  const totalSold = products.reduce(
    (sum, p) => sum + Number(p.sold_qty ?? 0),
    0
  );
  const totalAvailable = products.reduce(
    (sum, p) => sum + Number(p.stock_quantity ?? 0),
    0
  );

  // Modern UI styles
  const pageStyle = {
    minHeight: "100vh",
    background: "linear-gradient(180deg, #f8fafc 0%, #eef2ff 100%)",
    padding: "16px",
    fontFamily: "'Segoe UI', Arial, sans-serif",
    color: "#0f172a",
  };

  const containerStyle = {
    maxWidth: "980px",
    margin: "0 auto",
  };

  const headerCardStyle = {
    background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
    color: "#ffffff",
    padding: "20px 22px",
    borderRadius: "18px",
    boxShadow: "0 10px 25px rgba(15, 23, 42, 0.14)",
    marginBottom: "16px",
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  };

  const navGridStyle = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: "10px",
    marginBottom: "16px",
  };

  const navBtnBase = {
    padding: "14px 14px",
    fontSize: "15px",
    fontWeight: "700",
    color: "#ffffff",
    border: "none",
    borderRadius: "14px",
    cursor: "pointer",
    boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
    transition: "transform 0.12s ease, opacity 0.12s ease",
  };

  const cardStyle = {
    backgroundColor: "#ffffff",
    padding: "22px",
    border: "1px solid #e2e8f0",
    borderRadius: "18px",
    boxShadow: "0 8px 24px rgba(15, 23, 42, 0.05)",
  };

  const primaryActionBtn = {
    width: "100%",
    padding: "14px 18px",
    fontSize: "16px",
    fontWeight: "700",
    color: "#ffffff",
    border: "none",
    borderRadius: "12px",
    cursor: "pointer",
    boxShadow: "0 6px 16px rgba(15, 23, 42, 0.12)",
  };

  const smallBtnStyle = {
    padding: "8px 12px",
    fontSize: "13px",
    fontWeight: "700",
    color: "#ffffff",
    border: "none",
    borderRadius: "9px",
    cursor: "pointer",
  };

  const labelStyle = {
    display: "block",
    fontWeight: "700",
    fontSize: "14px",
    color: "#334155",
  };

  const inputStyle = {
    width: "100%",
    padding: "12px 14px",
    fontSize: "15px",
    borderRadius: "11px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#f8fafc",
    marginTop: "6px",
    marginBottom: "14px",
    boxSizing: "border-box",
    outline: "none",
  };

  const thStyle = {
    textAlign: "left",
    padding: "11px 12px",
    backgroundColor: "#f1f5f9",
    borderBottom: "2px solid #e2e8f0",
    fontSize: "13px",
    color: "#334155",
  };

  const tdStyle = {
    padding: "11px 12px",
    borderBottom: "1px solid #e2e8f0",
    fontSize: "14px",
    verticalAlign: "top",
  };

  const isErrorStatus =
    statusMsg.toLowerCase().includes("error") ||
    statusMsg.toLowerCase().includes("cannot") ||
    statusMsg.toLowerCase().includes("failed");

  return (
    <div style={pageStyle}>
      <div style={containerStyle}>
        {/* Top Brand Header */}
        <div style={headerCardStyle}>
          <div>
            <h1 style={{ margin: 0, fontSize: "24px", letterSpacing: "-0.3px" }}>
              Shop UAE App
            </h1>
            <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#cbd5e1" }}>
              Sales, Products, Helper Stock & Photo Storage
            </p>
          </div>
          <div
            style={{
              backgroundColor: "rgba(255,255,255,0.12)",
              padding: "8px 14px",
              borderRadius: "999px",
              fontSize: "13px",
              fontWeight: "700",
            }}
          >
            Products: {products.length} | Sales: {sales.length}
          </div>
        </div>

        {/* Stock Summary Bar */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: "10px",
            marginBottom: "16px",
          }}
        >
          <div
            style={{
              backgroundColor: "#eff6ff",
              border: "1px solid #bfdbfe",
              padding: "12px 14px",
              borderRadius: "14px",
            }}
          >
            <div style={{ fontSize: "12px", fontWeight: "700", color: "#1d4ed8" }}>
              Received Stock
            </div>
            <div style={{ fontSize: "20px", fontWeight: "800", marginTop: "2px" }}>
              {totalReceived} pcs
            </div>
          </div>

          <div
            style={{
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              padding: "12px 14px",
              borderRadius: "14px",
            }}
          >
            <div style={{ fontSize: "12px", fontWeight: "700", color: "#b91c1c" }}>
              Sold Stock
            </div>
            <div style={{ fontSize: "20px", fontWeight: "800", marginTop: "2px" }}>
              {totalSold} pcs
            </div>
          </div>

          <div
            style={{
              backgroundColor: "#f0fdf4",
              border: "1px solid #bbf7d0",
              padding: "12px 14px",
              borderRadius: "14px",
            }}
          >
            <div style={{ fontSize: "12px", fontWeight: "700", color: "#15803d" }}>
              Available Stock
            </div>
            <div style={{ fontSize: "20px", fontWeight: "800", marginTop: "2px" }}>
              {totalAvailable} pcs
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div style={navGridStyle}>
          <button
            type="button"
            onClick={() => setActiveTab("sales")}
            style={{
              ...navBtnBase,
              backgroundColor: "#16a34a",
              outline: activeTab === "sales" ? "4px solid #86efac" : "none",
            }}
          >
            Sales Zone
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("product")}
            style={{
              ...navBtnBase,
              backgroundColor: "#2563eb",
              outline: activeTab === "product" ? "4px solid #93c5fd" : "none",
            }}
          >
            Products & Edit/Delete
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("stock")}
            style={{
              ...navBtnBase,
              backgroundColor: "#ea580c",
              outline: activeTab === "stock" ? "4px solid #fdba74" : "none",
            }}
          >
            Stock & Helper
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("image")}
            style={{
              ...navBtnBase,
              backgroundColor: "#7c3aed",
              outline: activeTab === "image" ? "4px solid #ddd6fe" : "none",
            }}
          >
            Send & Store Photo
          </button>
        </div>

        {/* Status Banner */}
        <div
          style={{
            padding: "12px 16px",
            borderRadius: "14px",
            backgroundColor: isErrorStatus ? "#fef2f2" : "#ffffff",
            border: isErrorStatus ? "1px solid #fecaca" : "1px solid #e2e8f0",
            color: isErrorStatus ? "#b91c1c" : "#0f172a",
            fontWeight: "700",
            fontSize: "14px",
            marginBottom: "18px",
            boxShadow: "0 4px 12px rgba(15, 23, 42, 0.04)",
          }}
        >
          Status: {loading ? "Loading..." : statusMsg}
        </div>

        {/* Tab 1: Sales Zone */}
        {activeTab === "sales" && (
          <div style={cardStyle}>
            <h2 style={{ marginTop: 0, color: "#15803d", fontSize: "20px" }}>
              Sales Zone
            </h2>
            <form onSubmit={handleCreateSale}>
              <label style={labelStyle}>Invoice Number</label>
              <input
                style={inputStyle}
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                required
              />

              <label style={labelStyle}>Salesman ID</label>
              <input
                type="number"
                style={inputStyle}
                value={salesmanId}
                onChange={(e) => setSalesmanId(e.target.value)}
                required
              />

              <label style={labelStyle}>Customer Name</label>
              <input
                style={inputStyle}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />

              <label style={labelStyle}>Payment Method</label>
              <select
                style={inputStyle}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="transfer">Bank Transfer</option>
              </select>

              <label style={labelStyle}>Product ID</label>
              <input
                type="number"
                style={inputStyle}
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                required
              />

              <label style={labelStyle}>Quantity</label>
              <input
                type="number"
                style={inputStyle}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />

              <button
                type="submit"
                style={{ ...primaryActionBtn, backgroundColor: "#16a34a" }}
              >
                Save Sale
              </button>
            </form>

            <h3 style={{ marginTop: "26px", marginBottom: "12px" }}>
              Recent Sales ({sales.length})
            </h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>Invoice</th>
                    <th style={thStyle}>Customer</th>
                    <th style={thStyle}>Payment</th>
                    <th style={thStyle}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s) => (
                    <tr key={s.id}>
                      <td style={tdStyle}>
                        <strong>{s.invoice_number}</strong>
                      </td>
                      <td style={tdStyle}>{s.customer_name || "-"}</td>
                      <td style={tdStyle}>{s.payment_method}</td>
                      <td style={{ ...tdStyle, fontWeight: "700", color: "#15803d" }}>
                        {s.total_amount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Add / Edit / Delete Products */}
        {activeTab === "product" && (
          <div style={cardStyle}>
            <h2 style={{ marginTop: 0, color: "#1d4ed8", fontSize: "20px" }}>
              Add Product
            </h2>
            <form onSubmit={handleAddProduct}>
              <label style={labelStyle}>SKU</label>
              <input
                style={inputStyle}
                placeholder="e.g. SHIRT-300"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
              />

              <label style={labelStyle}>Product Name</label>
              <input
                style={inputStyle}
                placeholder="e.g. Cotton Shirt"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                required
              />

              <label style={labelStyle}>Description (Optional)</label>
              <input
                style={inputStyle}
                placeholder="e.g. Slim fit navy"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />

              <label style={labelStyle}>Purchase Price</label>
              <input
                type="number"
                step="0.01"
                style={inputStyle}
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                required
              />

              <label style={labelStyle}>Selling Price</label>
              <input
                type="number"
                step="0.01"
                style={inputStyle}
                placeholder="e.g. 300"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                required
              />

              <label style={labelStyle}>Opening Stock</label>
              <input
                type="number"
                style={inputStyle}
                value={openingStock}
                onChange={(e) => setOpeningStock(e.target.value)}
                required
              />

              <button
                type="submit"
                style={{ ...primaryActionBtn, backgroundColor: "#2563eb" }}
              >
                Save Product
              </button>
            </form>

            {editingId !== null && (
              <div
                style={{
                  marginTop: "24px",
                  padding: "18px",
                  border: "2px solid #2563eb",
                  borderRadius: "14px",
                  backgroundColor: "#eff6ff",
                }}
              >
                <h3 style={{ marginTop: 0, color: "#1d4ed8" }}>
                  Edit Product #{editingId}
                </h3>
                <form onSubmit={(e) => handleUpdateProduct(e, editingId)}>
                  <label style={labelStyle}>SKU</label>
                  <input
                    style={inputStyle}
                    value={editSku}
                    onChange={(e) => setEditSku(e.target.value)}
                    required
                  />

                  <label style={labelStyle}>Product Name</label>
                  <input
                    style={inputStyle}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />

                  <label style={labelStyle}>Description</label>
                  <input
                    style={inputStyle}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />

                  <label style={labelStyle}>Purchase Price</label>
                  <input
                    type="number"
                    step="0.01"
                    style={inputStyle}
                    value={editPurchasePrice}
                    onChange={(e) => setEditPurchasePrice(e.target.value)}
                    required
                  />

                  <label style={labelStyle}>Selling Price</label>
                  <input
                    type="number"
                    step="0.01"
                    style={inputStyle}
                    value={editSellingPrice}
                    onChange={(e) => setEditSellingPrice(e.target.value)}
                    required
                  />

                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <button
                      type="submit"
                      style={{
                        ...smallBtnStyle,
                        backgroundColor: "#16a34a",
                        padding: "12px 18px",
                      }}
                    >
                      Update Product
                    </button>
                    <button
                      type="button"
                      onClick={cancelEditProduct}
                      style={{
                        ...smallBtnStyle,
                        backgroundColor: "#64748b",
                        padding: "12px 18px",
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            <h3 style={{ marginTop: "26px", marginBottom: "12px" }}>
              Saved Products ({products.length})
            </h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>ID</th>
                    <th style={thStyle}>SKU</th>
                    <th style={thStyle}>Name</th>
                    <th style={thStyle}>Cost</th>
                    <th style={thStyle}>Sell</th>
                    <th style={thStyle}>Received</th>
                    <th style={thStyle}>Sold</th>
                    <th style={thStyle}>Stock</th>
                    <th style={thStyle}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td style={tdStyle}>{p.id}</td>
                      <td style={tdStyle}>
                        <span
                          style={{
                            backgroundColor: "#f1f5f9",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            fontWeight: "600",
                          }}
                        >
                          {p.sku}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        <strong>{p.name}</strong>
                        {p.description ? (
                          <div style={{ fontSize: "12px", color: "#64748b" }}>
                            {p.description}
                          </div>
                        ) : null}
                      </td>
                      <td style={tdStyle}>{p.purchase_price}</td>
                      <td style={tdStyle}>{p.selling_price}</td>
                      <td style={tdStyle}>{p.received_qty ?? p.stock_quantity}</td>
                      <td style={tdStyle}>{p.sold_qty ?? 0}</td>
                      <td style={{ ...tdStyle, fontWeight: "700" }}>{p.stock_quantity}</td>
                      <td style={tdStyle}>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => startEditProduct(p)}
                            style={{ ...smallBtnStyle, backgroundColor: "#0284c7" }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p.id, p.name)}
                            style={{ ...smallBtnStyle, backgroundColor: "#dc2626" }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Stock & Helper */}
        {activeTab === "stock" && (
          <div style={cardStyle}>
            <h2 style={{ marginTop: 0, color: "#c2410c", fontSize: "20px" }}>
              Helper Stock Update
            </h2>
            <form onSubmit={handleHelperStockAdjust} style={{ marginBottom: "26px" }}>
              <label style={labelStyle}>Product ID</label>
              <input
                type="number"
                style={inputStyle}
                value={helperProductId}
                onChange={(e) => setHelperProductId(e.target.value)}
                required
              />

              <label style={labelStyle}>Helper / User ID</label>
              <input
                type="number"
                style={inputStyle}
                value={helperUserId}
                onChange={(e) => setHelperUserId(e.target.value)}
              />

              <label style={labelStyle}>Quantity Change (+ add, - reduce)</label>
              <input
                type="number"
                style={inputStyle}
                placeholder="e.g. 5 or -2"
                value={helperQtyChange}
                onChange={(e) => setHelperQtyChange(e.target.value)}
                required
              />

              <label style={labelStyle}>Helper Note</label>
              <input
                style={inputStyle}
                value={helperNote}
                onChange={(e) => setHelperNote(e.target.value)}
              />

              <button
                type="submit"
                style={{ ...primaryActionBtn, backgroundColor: "#ea580c" }}
              >
                Save Helper Stock Update
              </button>
            </form>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px",
                marginBottom: "12px",
              }}
            >
              <h3 style={{ margin: 0, color: "#c2410c" }}>
                Stock & History ({movements.length})
              </h3>
              <button
                type="button"
                onClick={loadMovements}
                style={{ ...smallBtnStyle, backgroundColor: "#ea580c", padding: "10px 14px" }}
              >
                Refresh Stock
              </button>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>ID</th>
                    <th style={thStyle}>Product ID</th>
                    <th style={thStyle}>Type</th>
                    <th style={thStyle}>Change</th>
                    <th style={thStyle}>Balance After</th>
                    <th style={thStyle}>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td style={tdStyle}>{m.id}</td>
                      <td style={tdStyle}>{m.product_id}</td>
                      <td style={tdStyle}>{m.movement_type}</td>
                      <td
                        style={{
                          ...tdStyle,
                          fontWeight: "700",
                          color: Number(m.quantity_change) < 0 ? "#dc2626" : "#16a34a",
                        }}
                      >
                        {Number(m.quantity_change) > 0
                          ? `+${m.quantity_change}`
                          : m.quantity_change}
                      </td>
                      <td style={tdStyle}>{m.balance_after}</td>
                      <td style={tdStyle}>{m.note || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Send & Store Photos */}
        {activeTab === "image" && (
          <div style={cardStyle}>
            <h2 style={{ marginTop: 0, color: "#6d28d9", fontSize: "20px" }}>
              Send & Store Product Photo
            </h2>
            <form onSubmit={handleUploadImage}>
              <label style={labelStyle}>Product ID</label>
              <input
                type="number"
                style={inputStyle}
                value={imageProductId}
                onChange={(e) => {
                  setImageProductId(e.target.value);
                  loadProductImages(e.target.value);
                }}
                required
              />

              <label style={labelStyle}>Uploaded By User ID (Optional)</label>
              <input
                type="number"
                style={inputStyle}
                value={uploadedBy}
                onChange={(e) => setUploadedBy(e.target.value)}
              />

              <label style={labelStyle}>Select or Capture Photo</label>
              <input
                type="file"
                accept="image/*"
                style={inputStyle}
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                required
              />

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "16px",
                  fontWeight: "700",
                  fontSize: "14px",
                }}
              >
                <input
                  type="checkbox"
                  checked={isPrimaryImage}
                  onChange={(e) => setIsPrimaryImage(e.target.checked)}
                />
                Set as Primary Photo
              </label>

              <button
                type="submit"
                style={{ ...primaryActionBtn, backgroundColor: "#7c3aed" }}
              >
                Send & Save Photo
              </button>
            </form>

            {/* Stored / Uploaded Photos Gallery */}
            <div style={{ marginTop: "28px" }}>
              <h3 style={{ marginBottom: "14px", color: "#4c1d95" }}>
                Stored Photos ({uploadedPhotos.length})
              </h3>

              {uploadedPhotos.length === 0 ? (
                <p style={{ color: "#64748b", fontSize: "14px" }}>
                  No photos uploaded yet in this session. Select a photo above and click "Send & Save Photo".
                </p>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))",
                    gap: "14px",
                  }}
                >
                  {uploadedPhotos.map((photo) => (
                    <div
                      key={photo.id}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: "14px",
                        padding: "10px",
                        backgroundColor: "#f8fafc",
                      }}
                    >
                      <img
                        src={photo.fullUrl}
                        alt={`Product ${photo.product_id}`}
                        style={{
                          width: "100%",
                          height: "140px",
                          objectFit: "cover",
                          borderRadius: "10px",
                          marginBottom: "8px",
                        }}
                      />
                      <div style={{ fontSize: "13px", fontWeight: "700" }}>
                        Product #{photo.product_id}
                        {photo.is_primary ? (
                          <span
                            style={{
                              marginLeft: "6px",
                              backgroundColor: "#ede9fe",
                              color: "#6d28d9",
                              padding: "2px 7px",
                              borderRadius: "6px",
                              fontSize: "11px",
                            }}
                          >
                            Primary
                          </span>
                        ) : null}
                      </div>
                      <div
                        style={{
                          fontSize: "12px",
                          color: "#64748b",
                          marginTop: "2px",
                          wordBreak: "break-all",
                        }}
                      >
                        {photo.image_url}
                      </div>
                      <button
                        type="button"
                        onClick={() => removePhotoFromView(photo.id)}
                        style={{
                          ...smallBtnStyle,
                          backgroundColor: "#ef4444",
                          marginTop: "8px",
                          width: "100%",
                        }}
                      >
                        Hide from List
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}