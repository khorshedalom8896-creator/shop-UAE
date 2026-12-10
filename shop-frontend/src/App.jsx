import { useState, useEffect, useCallback } from "react";

const API_BASE = (
  import.meta.env.VITE_API_URL || "https://shop-uae.onrender.com"
).replace(/\/+$/, "");

// ---------------- API HELPERS ----------------

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, options);

  const text = await response.text();
  let data = {};

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text || "Invalid server response" };
  }

  if (!response.ok) {
    const detail = Array.isArray(data.detail)
      ? data.detail.map((item) => item.msg || JSON.stringify(item)).join(", ")
      : data.detail || data.message || `HTTP Error ${response.status}`;

    throw new Error(detail);
  }

  return data;
}

function money(value) {
  return Number(value || 0).toFixed(2);
}

function stockOf(product) {
  return Number(
    product.stock_quantity ?? product.stock ?? 0
  );
}

function imageUrl(url) {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }
  return `${API_BASE}${url.startsWith("/") ? "" : "/"}${url}`;
}

// ---------------- MAIN APP ----------------

export default function App() {
  const [activeTab, setActiveTab] = useState("sales");

  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [movements, setMovements] = useState([]);

  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Ready");
  const [errorStatus, setErrorStatus] = useState(false);

  // Sales form
  const [invoiceNumber, setInvoiceNumber] = useState(
    `INV-${Date.now().toString().slice(-6)}`
  );
  const [customerName, setCustomerName] = useState("Walk-in Customer");
  const [salesmanName, setSalesmanName] = useState("Sales");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("1");

  // Add product form
  const [sku, setSku] = useState("");
  const [productName, setProductName] = useState("");
  const [description, setDescription] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [openingStock, setOpeningStock] = useState("0");

  // Edit product
  const [editingId, setEditingId] = useState(null);
  const [editSku, setEditSku] = useState("");
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPurchasePrice, setEditPurchasePrice] = useState("");
  const [editSellingPrice, setEditSellingPrice] = useState("");
  const [editStock, setEditStock] = useState("");

  // Stock form
  const [helperProductId, setHelperProductId] = useState("");
  const [helperName, setHelperName] = useState("Helper");
  const [helperQtyChange, setHelperQtyChange] = useState("5");
  const [helperNote, setHelperNote] = useState("");

  // Image form
  const [imageProductId, setImageProductId] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);

  // ---------------- STATUS ----------------

  function showMessage(message, isError = false) {
    setStatusMsg(message);
    setErrorStatus(isError);
  }

  // ---------------- LOAD DATA ----------------

  const loadProducts = useCallback(async () => {
    try {
      const data = await apiRequest("/products");

      if (!Array.isArray(data)) {
        throw new Error("Products response is not a list.");
      }

      setProducts(data);

      if (data.length > 0) {
        setProductId((old) =>
          data.some((p) => String(p.id) === old)
            ? old
            : String(data[0].id)
        );

        setHelperProductId((old) =>
          data.some((p) => String(p.id) === old)
            ? old
            : String(data[0].id)
        );

        setImageProductId((old) =>
          data.some((p) => String(p.id) === old)
            ? old
            : String(data[0].id)
        );
      } else {
        setProductId("");
        setHelperProductId("");
        setImageProductId("");
      }

      return data;
    } catch (error) {
      showMessage(`Products: ${error.message}`, true);
      return [];
    }
  }, []);

  const loadSales = useCallback(async () => {
    try {
      const data = await apiRequest("/sales");

      if (!Array.isArray(data)) {
        throw new Error("Sales response is not a list.");
      }

      setSales(data);
    } catch (error) {
      showMessage(`Sales: ${error.message}`, true);
    }
  }, []);

  const loadMovements = useCallback(async () => {
    try {
      const data = await apiRequest("/stock/movements");

      if (!Array.isArray(data)) {
        throw new Error("Stock response is not a list.");
      }

      setMovements(data);
    } catch (error) {
      showMessage(`Stock: ${error.message}`, true);
    }
  }, []);

  async function refreshAll() {
    setLoading(true);

    try {
      await Promise.all([
        loadProducts(),
        loadSales(),
        loadMovements(),
      ]);

      showMessage("Data refreshed successfully.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    async function loadTabData() {
      setLoading(true);

      try {
        if (activeTab === "sales") {
          await Promise.all([loadProducts(), loadSales()]);
        } else if (activeTab === "product") {
          await loadProducts();
        } else if (activeTab === "stock") {
          await Promise.all([loadProducts(), loadMovements()]);
        } else if (activeTab === "image") {
          await loadProducts();
        }
      } finally {
        setLoading(false);
      }
    }

    loadTabData();
  }, [activeTab, loadProducts, loadSales, loadMovements]);

  // ---------------- SALES ----------------

  async function handleCreateSale(e) {
    e.preventDefault();

    const selectedProduct = products.find(
      (p) => String(p.id) === String(productId)
    );

    const qty = Number(quantity);

    if (!selectedProduct) {
      showMessage("Please select a valid product.", true);
      return;
    }

    if (!Number.isInteger(qty) || qty < 1) {
      showMessage("Quantity must be at least 1.", true);
      return;
    }

    if (qty > stockOf(selectedProduct)) {
      showMessage(
        `Not enough stock. Available: ${stockOf(selectedProduct)}`,
        true
      );
      return;
    }

    setLoading(true);

    try {
      const data = await apiRequest("/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoice_number: invoiceNumber.trim(),
          customer_name: customerName.trim() || "Walk-in Customer",
          payment_method: paymentMethod,
          helper_name: salesmanName.trim() || "Sales",
          items: [
            {
              product_id: Number(productId),
              quantity: qty,
            },
          ],
        }),
      });

      showMessage(
        `Sale saved! Invoice: ${data.invoice_number}`
      );

      setInvoiceNumber(`INV-${Date.now().toString().slice(-6)}`);
      setQuantity("1");

      await Promise.all([loadSales(), loadProducts(), loadMovements()]);
    } catch (error) {
      showMessage(`Sale error: ${error.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // ---------------- ADD PRODUCT ----------------

  async function handleAddProduct(e) {
    e.preventDefault();

    if (!productName.trim()) {
      showMessage("Product name is required.", true);
      return;
    }

    const buy = Number(purchasePrice);
    const sell = Number(sellingPrice);
    const stock = Number(openingStock);

    if (
      !Number.isFinite(buy) ||
      !Number.isFinite(sell) ||
      !Number.isInteger(stock) ||
      buy < 0 ||
      sell < 0 ||
      stock < 0
    ) {
      showMessage("Enter valid price and stock values.", true);
      return;
    }

    setLoading(true);

    try {
      const data = await apiRequest("/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: sku.trim() || `SKU-${Date.now()}`,
          name: productName.trim(),
          description: description.trim(),
          price: sell,
          selling_price: sell,
          purchase_price: buy,
          stock: stock,
          opening_stock: stock,
        }),
      });

      showMessage(
        `Product saved! ${data.name} | ID: ${data.id}`
      );

      setSku("");
      setProductName("");
      setDescription("");
      setPurchasePrice("");
      setSellingPrice("");
      setOpeningStock("0");

      await Promise.all([loadProducts(), loadMovements()]);
    } catch (error) {
      showMessage(`Product error: ${error.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // ---------------- EDIT PRODUCT ----------------

  function startEditProduct(product) {
    setEditingId(product.id);
    setEditSku(product.sku || "");
    setEditName(product.name || "");
    setEditDescription(product.description || "");
    setEditPurchasePrice(String(product.purchase_price ?? 0));
    setEditSellingPrice(
      String(product.selling_price ?? product.price ?? 0)
    );
    setEditStock(String(stockOf(product)));
  }

  function cancelEditProduct() {
    setEditingId(null);
    setEditSku("");
    setEditName("");
    setEditDescription("");
    setEditPurchasePrice("");
    setEditSellingPrice("");
    setEditStock("");
  }

  async function handleUpdateProduct(e) {
    e.preventDefault();

    const buy = Number(editPurchasePrice);
    const sell = Number(editSellingPrice);
    const stock = Number(editStock);

    if (
      !editName.trim() ||
      !Number.isFinite(buy) ||
      !Number.isFinite(sell) ||
      !Number.isInteger(stock) ||
      buy < 0 ||
      sell < 0 ||
      stock < 0
    ) {
      showMessage("Please enter valid product details.", true);
      return;
    }

    setLoading(true);

    try {
      await apiRequest(`/products/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: editSku.trim(),
          name: editName.trim(),
          description: editDescription.trim(),
          price: sell,
          selling_price: sell,
          purchase_price: buy,
          stock: stock,
        }),
      });

      showMessage(`Product #${editingId} updated successfully.`);

      cancelEditProduct();

      await Promise.all([loadProducts(), loadMovements()]);
    } catch (error) {
      showMessage(`Update error: ${error.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // ---------------- DELETE PRODUCT ----------------

  async function handleDeleteProduct(product) {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${product.name}"?`
    );

    if (!confirmed) return;

    setLoading(true);

    try {
      await apiRequest(`/products/${product.id}`, {
        method: "DELETE",
      });

      if (editingId === product.id) {
        cancelEditProduct();
      }

      showMessage(`Product "${product.name}" deleted.`);

      await loadProducts();
    } catch (error) {
      showMessage(`Delete error: ${error.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // ---------------- STOCK / HELPER ----------------

  async function handleHelperStockAdjust(e) {
    e.preventDefault();

    const qty = Number(helperQtyChange);

    if (!Number.isInteger(qty) || qty === 0) {
      showMessage("Quantity must be a non-zero whole number.", true);
      return;
    }

    const selectedProduct = products.find(
      (p) => String(p.id) === String(helperProductId)
    );

    if (!selectedProduct) {
      showMessage("Please select a valid product.", true);
      return;
    }

    if (stockOf(selectedProduct) + qty < 0) {
      showMessage("Stock cannot be negative.", true);
      return;
    }

    setLoading(true);

    try {
      const data = await apiRequest("/stock/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: Number(helperProductId),
          quantity_change: qty,
          movement_type: "helper_update",
          helper_name: helperName.trim() || "Helper",
          note: helperNote.trim() || "Helper stock update",
        }),
      });

      showMessage(
        `Stock updated! New stock: ${data.new_stock_quantity}`
      );

      setHelperQtyChange("5");
      setHelperNote("");

      await Promise.all([loadProducts(), loadMovements()]);
    } catch (error) {
      showMessage(`Stock error: ${error.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // ---------------- IMAGE UPLOAD ----------------

  async function handleUploadImage(e) {
    e.preventDefault();

    if (!selectedFile) {
      showMessage("Please select a photo first.", true);
      return;
    }

    const product = products.find(
      (p) => String(p.id) === String(imageProductId)
    );

    if (!product) {
      showMessage("Please select a valid product.", true);
      return;
    }

    if (!selectedFile.type.startsWith("image/")) {
      showMessage("Please select an image file.", true);
      return;
    }

    if (selectedFile.size > 10 * 1024 * 1024) {
      showMessage("Image must be smaller than 10 MB.", true);
      return;
    }

    setLoading(true);
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      // Backend supports POST /upload
      const uploaded = await apiRequest("/upload", {
        method: "POST",
        body: formData,
      });

      if (!uploaded.url) {
        throw new Error("Backend did not return an image URL.");
      }

      // Save uploaded image URL in product.image_url
      await apiRequest(`/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_url: uploaded.url,
        }),
      });

      setSelectedFile(null);

      const fileInput = document.getElementById("product-photo-input");
      if (fileInput) fileInput.value = "";

      showMessage(`Photo uploaded and saved for ${product.name}.`);

      await loadProducts();
    } catch (error) {
      showMessage(`Image upload error: ${error.message}`, true);
    } finally {
      setLoading(false);
      setIsUploading(false);
    }
  }

  // ---------------- REMOVE PRODUCT PHOTO ----------------

  async function handleRemovePhoto(product) {
    if (!product.image_url) return;

    const confirmed = window.confirm(
      `Remove photo from "${product.name}"?`
    );

    if (!confirmed) return;

    setLoading(true);

    try {
      await apiRequest(`/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_url: "",
        }),
      });

      showMessage("Product photo removed from the product.");

      await loadProducts();
    } catch (error) {
      showMessage(`Photo removal error: ${error.message}`, true);
    } finally {
      setLoading(false);
    }
  }

  // ---------------- TOTALS ----------------

  const totalReceived = products.reduce(
    (sum, p) => sum + Number(p.received_qty || 0),
    0
  );

  const totalSold = products.reduce(
    (sum, p) => sum + Number(p.sold_qty || 0),
    0
  );

  const totalAvailable = products.reduce(
    (sum, p) => sum + stockOf(p),
    0
  );

  const selectedProduct = products.find(
    (p) => String(p.id) === String(productId)
  );

  // ---------------- STYLES ----------------

  const page = {
    minHeight: "100vh",
    background: "linear-gradient(180deg,#f8fafc,#eef2ff)",
    padding: "16px",
    fontFamily: "Arial, sans-serif",
    color: "#0f172a",
  };

  const container = {
    maxWidth: "1100px",
    margin: "0 auto",
  };

  const card = {
    background: "#fff",
    padding: "20px",
    borderRadius: "16px",
    border: "1px solid #e2e8f0",
    marginBottom: "16px",
    boxShadow: "0 5px 18px rgba(15,23,42,.05)",
  };

  const label = {
    display: "block",
    fontSize: "14px",
    fontWeight: "700",
    marginBottom: "6px",
    color: "#334155",
  };

  const input = {
    width: "100%",
    padding: "12px",
    marginBottom: "15px",
    border: "1px solid #cbd5e1",
    borderRadius: "9px",
    boxSizing: "border-box",
    fontSize: "15px",
    background: "#f8fafc",
  };

  const button = {
    border: "none",
    borderRadius: "9px",
    padding: "12px 16px",
    fontWeight: "700",
    color: "#fff",
    cursor: "pointer",
    fontSize: "14px",
  };

  const primaryButton = {
    ...button,
    width: "100%",
    padding: "14px",
    fontSize: "16px",
  };

  const th = {
    padding: "12px",
    textAlign: "left",
    background: "#f1f5f9",
    fontSize: "13px",
    whiteSpace: "nowrap",
  };

  const td = {
    padding: "12px",
    borderBottom: "1px solid #e2e8f0",
    fontSize: "14px",
    verticalAlign: "middle",
  };

  const navItems = [
    { id: "sales", title: "Sales Zone", color: "#16a34a" },
    { id: "product", title: "Products", color: "#2563eb" },
    { id: "stock", title: "Stock & Helper", color: "#ea580c" },
    { id: "image", title: "Product Photos", color: "#7c3aed" },
  ];

  // ---------------- UI ----------------

  return (
    <div style={page}>
      <div style={container}>

        {/* HEADER */}

        <header
          style={{
            background: "linear-gradient(135deg,#0f172a,#334155)",
            color: "#fff",
            padding: "22px",
            borderRadius: "16px",
            marginBottom: "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: "25px" }}>
                Shop UAE App
              </h1>
              <p style={{ marginBottom: 0, color: "#cbd5e1" }}>
                Sales, Products, Stock & Photo Management
              </p>
            </div>

            <button
              type="button"
              onClick={refreshAll}
              disabled={loading}
              style={{ ...button, background: "#475569" }}
            >
              {loading ? "Loading..." : "↻ Refresh All"}
            </button>
          </div>
        </header>

        {/* SUMMARY */}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))",
            gap: "10px",
            marginBottom: "16px",
          }}
        >
          {[
            {
              title: "Products",
              value: products.length,
              color: "#2563eb",
            },
            {
              title: "Received Stock",
              value: totalReceived,
              color: "#0d9488",
            },
            {
              title: "Sold Stock",
              value: totalSold,
              color: "#dc2626",
            },
            {
              title: "Available Stock",
              value: totalAvailable,
              color: "#16a34a",
            },
            {
              title: "Total Sales",
              value: sales.length,
              color: "#7c3aed",
            },
          ].map((item) => (
            <div
              key={item.title}
              style={{
                background: "#fff",
                border: "1px solid #e2e8f0",
                borderRadius: "13px",
                padding: "15px",
              }}
            >
              <div style={{ color: item.color, fontWeight: "700", fontSize: "13px" }}>
                {item.title}
              </div>
              <div style={{ fontSize: "23px", fontWeight: "800", marginTop: "5px" }}>
                {item.value}
              </div>
            </div>
          ))}
        </div>

        {/* NAVIGATION */}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))",
            gap: "9px",
            marginBottom: "16px",
          }}
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              style={{
                ...button,
                background: item.color,
                outline:
                  activeTab === item.id
                    ? "3px solid #94a3b8"
                    : "none",
              }}
            >
              {item.title}
            </button>
          ))}
        </div>

        {/* STATUS */}

        <div
          style={{
            padding: "13px",
            marginBottom: "16px",
            borderRadius: "10px",
            background: errorStatus ? "#fef2f2" : "#fff",
            border: `1px solid ${errorStatus ? "#fecaca" : "#e2e8f0"}`,
            color: errorStatus ? "#b91c1c" : "#334155",
            fontWeight: "700",
            fontSize: "14px",
          }}
        >
          {loading ? "Please wait..." : statusMsg}
        </div>

        {/* ================= SALES ================= */}

        {activeTab === "sales" && (
          <section style={card}>
            <h2 style={{ color: "#15803d", marginTop: 0 }}>
              Create New Sale
            </h2>

            <form onSubmit={handleCreateSale}>
              <label style={label}>Invoice Number</label>
              <input
                style={input}
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                required
              />

              <label style={label}>Customer Name</label>
              <input
                style={input}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />

              <label style={label}>Salesman / Staff Name</label>
              <input
                style={input}
                value={salesmanName}
                onChange={(e) => setSalesmanName(e.target.value)}
              />

              <label style={label}>Payment Method</label>
              <select
                style={input}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="transfer">Bank Transfer</option>
              </select>

              <label style={label}>Select Product</label>
              <select
                style={input}
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                required
              >
                <option value="">Choose Product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} | ID: {p.id} | Stock: {stockOf(p)}
                  </option>
                ))}
              </select>

              {selectedProduct && (
                <div
                  style={{
                    padding: "12px",
                    background: "#f0fdf4",
                    borderRadius: "9px",
                    marginBottom: "14px",
                  }}
                >
                  Available Stock: <strong>{stockOf(selectedProduct)}</strong>
                  {" | "}
                  Selling Price: <strong>{money(selectedProduct.selling_price ?? selectedProduct.price)}</strong>
                </div>
              )}

              <label style={label}>Quantity</label>
              <input
                type="number"
                min="1"
                step="1"
                style={input}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />

              <button
                disabled={loading || products.length === 0}
                style={{ ...primaryButton, background: "#16a34a" }}
              >
                Save Sale
              </button>
            </form>

            <h3 style={{ marginTop: "28px" }}>
              Recent Sales ({sales.length})
            </h3>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>Invoice</th>
                    <th style={th}>Customer</th>
                    <th style={th}>Payment</th>
                    <th style={th}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s) => (
                    <tr key={s.id}>
                      <td style={td}>{s.invoice_number || "-"}</td>
                      <td style={td}>{s.customer_name || "-"}</td>
                      <td style={td}>{s.payment_method || "-"}</td>
                      <td style={td}>{money(s.total ?? s.total_amount)}</td>
                    </tr>
                  ))}

                  {sales.length === 0 && (
                    <tr>
                      <td style={td} colSpan="4">
                        No sales found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ================= PRODUCTS ================= */}

        {activeTab === "product" && (
          <section style={card}>
            <h2 style={{ color: "#2563eb", marginTop: 0 }}>
              Add New Product
            </h2>

            <form onSubmit={handleAddProduct}>
              <label style={label}>SKU</label>
              <input
                style={input}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g. SHIRT-300"
              />

              <label style={label}>Product Name</label>
              <input
                style={input}
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="Product name"
                required
              />

              <label style={label}>Description</label>
              <input
                style={input}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description"
              />

              <label style={label}>Purchase Price</label>
              <input
                type="number"
                min="0"
                step="0.01"
                style={input}
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                required
              />

              <label style={label}>Selling Price</label>
              <input
                type="number"
                min="0"
                step="0.01"
                style={input}
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                required
              />

              <label style={label}>Opening Stock</label>
              <input
                type="number"
                min="0"
                step="1"
                style={input}
                value={openingStock}
                onChange={(e) => setOpeningStock(e.target.value)}
                required
              />

              <button
                disabled={loading}
                style={{ ...primaryButton, background: "#2563eb" }}
              >
                Save Product
              </button>
            </form>

            {/* EDIT FORM */}

            {editingId !== null && (
              <div
                style={{
                  marginTop: "25px",
                  padding: "18px",
                  border: "2px solid #2563eb",
                  borderRadius: "12px",
                  background: "#eff6ff",
                }}
              >
                <h3 style={{ marginTop: 0 }}>
                  Edit Product #{editingId}
                </h3>

                <form onSubmit={handleUpdateProduct}>
                  <label style={label}>SKU</label>
                  <input
                    style={input}
                    value={editSku}
                    onChange={(e) => setEditSku(e.target.value)}
                    required
                  />

                  <label style={label}>Product Name</label>
                  <input
                    style={input}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />

                  <label style={label}>Description</label>
                  <input
                    style={input}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />

                  <label style={label}>Purchase Price</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    style={input}
                    value={editPurchasePrice}
                    onChange={(e) => setEditPurchasePrice(e.target.value)}
                    required
                  />

                  <label style={label}>Selling Price</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    style={input}
                    value={editSellingPrice}
                    onChange={(e) => setEditSellingPrice(e.target.value)}
                    required
                  />

                  <label style={label}>Current Stock</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    style={input}
                    value={editStock}
                    onChange={(e) => setEditStock(e.target.value)}
                    required
                  />

                  <div style={{ display: "flex", gap: "10px" }}>
                    <button
                      disabled={loading}
                      style={{ ...button, background: "#16a34a" }}
                    >
                      Update Product
                    </button>

                    <button
                      type="button"
                      onClick={cancelEditProduct}
                      style={{ ...button, background: "#64748b" }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* PRODUCT LIST */}

            <h3 style={{ marginTop: "28px" }}>
              Saved Products ({products.length})
            </h3>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>Photo</th>
                    <th style={th}>ID</th>
                    <th style={th}>SKU</th>
                    <th style={th}>Product</th>
                    <th style={th}>Cost</th>
                    <th style={th}>Sell</th>
                    <th style={th}>Received</th>
                    <th style={th}>Sold</th>
                    <th style={th}>Stock</th>
                    <th style={th}>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td style={td}>
                        {p.image_url ? (
                          <img
                            src={imageUrl(p.image_url)}
                            alt={p.name}
                            style={{
                              width: "48px",
                              height: "48px",
                              objectFit: "cover",
                              borderRadius: "7px",
                            }}
                          />
                        ) : (
                          "No photo"
                        )}
                      </td>

                      <td style={td}>{p.id}</td>
                      <td style={td}>{p.sku}</td>
                      <td style={td}>
                        <strong>{p.name}</strong>
                        {p.description && (
                          <div style={{ color: "#64748b", fontSize: "12px" }}>
                            {p.description}
                          </div>
                        )}
                      </td>
                      <td style={td}>{money(p.purchase_price)}</td>
                      <td style={td}>
                        {money(p.selling_price ?? p.price)}
                      </td>
                      <td style={td}>{p.received_qty ?? 0}</td>
                      <td style={td}>{p.sold_qty ?? 0}</td>
                      <td style={td}>
                        <strong>{stockOf(p)}</strong>
                      </td>

                      <td style={td}>
                        <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => startEditProduct(p)}
                            style={{ ...button, background: "#0284c7", padding: "8px" }}
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            style={{ ...button, background: "#dc2626", padding: "8px" }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {products.length === 0 && (
                    <tr>
                      <td style={td} colSpan="10">
                        No products found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ================= STOCK ================= */}

        {activeTab === "stock" && (
          <section style={card}>
            <h2 style={{ color: "#c2410c", marginTop: 0 }}>
              Helper Stock Management
            </h2>

            <form onSubmit={handleHelperStockAdjust}>
              <label style={label}>Select Product</label>
              <select
                style={input}
                value={helperProductId}
                onChange={(e) => setHelperProductId(e.target.value)}
                required
              >
                <option value="">Choose Product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} | Stock: {stockOf(p)}
                  </option>
                ))}
              </select>

              <label style={label}>Helper Name</label>
              <input
                style={input}
                value={helperName}
                onChange={(e) => setHelperName(e.target.value)}
                required
              />

              <label style={label}>Quantity Change (+ Add / - Reduce)</label>
              <input
                type="number"
                step="1"
                style={input}
                value={helperQtyChange}
                onChange={(e) => setHelperQtyChange(e.target.value)}
                required
              />

              <label style={label}>Note</label>
              <input
                style={input}
                value={helperNote}
                onChange={(e) => setHelperNote(e.target.value)}
                placeholder="Stock update note"
              />

              <button
                disabled={loading || products.length === 0}
                style={{ ...primaryButton, background: "#ea580c" }}
              >
                Save Stock Update
              </button>
            </form>

            <h3 style={{ marginTop: "28px" }}>
              Stock History ({movements.length})
            </h3>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>ID</th>
                    <th style={th}>Product</th>
                    <th style={th}>Type</th>
                    <th style={th}>Change</th>
                    <th style={th}>Balance</th>
                    <th style={th}>Helper</th>
                    <th style={th}>Note</th>
                  </tr>
                </thead>

                <tbody>
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td style={td}>{m.id}</td>
                      <td style={td}>
                        {m.product_name || `#${m.product_id}`}
                      </td>
                      <td style={td}>{m.movement_type}</td>
                      <td
                        style={{
                          ...td,
                          fontWeight: "700",
                          color: Number(m.quantity_change) < 0
                            ? "#dc2626"
                            : "#16a34a",
                        }}
                      >
                        {Number(m.quantity_change) > 0
                          ? `+${m.quantity_change}`
                          : m.quantity_change}
                      </td>
                      <td style={td}>{m.balance_after}</td>
                      <td style={td}>{m.helper_name || "-"}</td>
                      <td style={td}>{m.note || "-"}</td>
                    </tr>
                  ))}

                  {movements.length === 0 && (
                    <tr>
                      <td style={td} colSpan="7">
                        No stock history found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              onClick={loadMovements}
              disabled={loading}
              style={{
                ...button,
                background: "#ea580c",
                marginTop: "14px",
              }}
            >
              Refresh Stock History
            </button>
          </section>
        )}

        {/* ================= PRODUCT PHOTOS ================= */}

        {activeTab === "image" && (
          <section style={card}>
            <h2 style={{ color: "#6d28d9", marginTop: 0 }}>
              Product Photo Management
            </h2>

            <form onSubmit={handleUploadImage}>
              <label style={label}>Select Product</label>
              <select
                style={input}
                value={imageProductId}
                onChange={(e) => setImageProductId(e.target.value)}
                required
              >
                <option value="">Choose Product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} | ID: {p.id}
                  </option>
                ))}
              </select>

              <label style={label}>Select or Capture Photo</label>
              <input
                id="product-photo-input"
                type="file"
                accept="image/*"
                capture="environment"
                style={input}
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                required
              />

              {selectedFile && (
                <p style={{ fontSize: "13px", color: "#64748b" }}>
                  Selected: {selectedFile.name}
                </p>
              )}

              <button
                disabled={loading || isUploading || !selectedFile || !imageProductId}
                style={{ ...primaryButton, background: "#7c3aed" }}
              >
                {isUploading ? "Uploading..." : "Upload & Save Photo"}
              </button>
            </form>

            <h3 style={{ marginTop: "28px" }}>
              Saved Product Photos
            </h3>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))",
                gap: "14px",
              }}
            >
              {products
                .filter((p) => p.image_url)
                .map((p) => (
                  <div
                    key={p.id}
                    style={{
                      border: "1px solid #e2e8f0",
                      padding: "10px",
                      borderRadius: "12px",
                      background: "#f8fafc",
                    }}
                  >
                    <img
                      src={imageUrl(p.image_url)}
                      alt={p.name}
                      style={{
                        width: "100%",
                        height: "150px",
                        objectFit: "cover",
                        borderRadius: "8px",
                      }}
                    />

                    <div style={{ fontWeight: "700", marginTop: "10px" }}>
                      {p.name}
                    </div>

                    <div style={{ fontSize: "12px", color: "#64748b" }}>
                      Product ID: {p.id}
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleRemovePhoto(p)}
                      style={{
                        ...button,
                        background: "#dc2626",
                        width: "100%",
                        marginTop: "10px",
                      }}
                    >
                      Remove Photo
                    </button>
                  </div>
                ))}
            </div>

            {products.filter((p) => p.image_url).length === 0 && (
              <p style={{ color: "#64748b" }}>
                No product photos saved yet.
              </p>
            )}
          </section>
        )}

        {/* FOOTER */}

        <footer
          style={{
            textAlign: "center",
            padding: "18px",
            color: "#64748b",
            fontSize: "12px",
          }}
        >
          Shop UAE App | Backend: {API_BASE}
        </footer>
      </div>
    </div>
  );
}