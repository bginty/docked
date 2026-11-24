import Foundation
import Capacitor
import StoreKit
import WebKit

// App Store checkout requires an explicitly configured archive and current
// authenticated server admission. App Review and TestFlight use the sandbox.
@objc(DockedAppleBillingPlugin)
public class DockedAppleBillingPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DockedAppleBillingPlugin"
    public let jsName = "DockedAppleBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "capabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "products", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reconcile", returnType: CAPPluginReturnPromise)
    ]
    private struct Configuration: Decodable {
        let enabled: Bool
        let origin: String
        let environment: String
        let products: [String]
        let releaseProducts: [String: Int]
    }
    private enum StoreMode: String {
        case sandbox = "test"
        case production
        var endpoint: String { self == .production ? "/api/store/apple/commercial" : "/api/store/apple/test" }
    }
    var destination: AppStoreDestination?
    private var config: Configuration?
    private var coordinator: StorePurchaseCoordinator?
    private let redirects = NoBillingRedirects()

    public override func load() {
        // A missing/invalid bundle file is unavailable, never a fallback product.
        guard let url = Bundle.main.url(forResource: "DockedStoreConfiguration", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let c = try? JSONDecoder().decode(Configuration.self, from: data),
              c.environment == "sandbox", c.origin == AppStoreDestination.liveOrigin,
              let destination = destination, destination.store != .closed else { return }
        config = c
        Task { @MainActor in
            let ids = Set(c.releaseProducts.keys)
            self.coordinator = StorePurchaseCoordinator(approvedProducts: ids)
            if !ids.isEmpty {
                self.coordinator?.observe { [weak self] transaction, signed in
                    guard let self = self else { return false }
                    return try await self.verify(transaction, signed)
                }
            }
        }
    }
    @MainActor private func storeMode() async throws -> StoreMode {
        guard config != nil, let destination = destination else { throw StorePurchaseCoordinator.Failure.unavailable }
        switch destination.store {
        case .production: return .production
        case .sandbox: return .sandbox
        case .closed: throw StorePurchaseCoordinator.Failure.unavailable
        }
    }
    @MainActor private func request(_ mode: StoreMode, _ body: [String: Any]? = nil) async throws -> [String: Any] {
        let selected = try await storeMode()
        guard mode == selected,
              let origin = destination?.origin, let url = URL(string: origin + mode.endpoint), let host = url.host,
              let web = bridge?.webView else { throw StorePurchaseCoordinator.Failure.unavailable }
        func atPinnedOrigin() -> Bool {
            guard let visible = web.url else { return false }
            return visible.scheme == "https" && visible.host == host && visible.port == nil && visible.user == nil && visible.password == nil
        }
        guard atPinnedOrigin() else { throw StorePurchaseCoordinator.Failure.unavailable }
        let cookies = await web.configuration.websiteDataStore.httpCookieStore.allCookies()
        guard atPinnedOrigin() else { throw StorePurchaseCoordinator.Failure.unavailable }
        // Copy only this origin's current cookies into one ephemeral request.
        // Never use shared cookie storage, persist receipts or log raw failures.
        let allowed = cookies.filter {
            let domain = $0.domain.hasPrefix(".") ? String($0.domain.dropFirst()) : $0.domain
            let path = $0.path
            let inPath = url.path == path || url.path.hasPrefix(path.hasSuffix("/") ? path : path + "/")
            return domain == host && inPath && ($0.expiresDate.map { $0 > Date() } ?? true)
        }
        var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 20)
        for (key, value) in HTTPCookie.requestHeaderFields(with: allowed) { r.setValue(value, forHTTPHeaderField: key) }
        r.setValue(origin, forHTTPHeaderField: "Origin")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body = body {
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        let session = URLSession(configuration: configuration, delegate: redirects, delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: r)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200,
              http.url?.absoluteString == url.absoluteString, data.count <= 65536,
              let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw StorePurchaseCoordinator.Failure.serverNotFulfilled }
        return json
    }
    @MainActor private func admitted(_ mode: StoreMode) async throws -> [String: Any] {
        let s = try await request(mode)
        guard s["environment"] as? String == mode.rawValue,
              mode == .sandbox || s["enabled"] as? Bool == true,
              let token = s["accountBinding"] as? String,
              UUID(uuidString: token) != nil, let member = s["member"] as? String, !member.isEmpty else { throw StorePurchaseCoordinator.Failure.unavailable }
        return s
    }
    @MainActor private func verify(_ transaction: Transaction, _ signed: String) async throws -> Bool {
        let mode: StoreMode
        if #available(iOS 16.0, *) {
            switch transaction.environment {
            case .sandbox: mode = .sandbox
            case .production: mode = .production
            default: throw StorePurchaseCoordinator.Failure.unavailable
            }
        } else { mode = try await storeMode() }
        guard let binding = transaction.appAccountToken else { return false }
        if mode == .sandbox {
            let session = try await admitted(mode)
            guard let token = session["accountBinding"] as? String, UUID(uuidString: token) == binding else { return false }
        }
        // The signed-in member may change during this round trip. The route must
        // independently bind the JWS to its session and acknowledge the committed ID.
        let result = try await request(mode, ["token": signed])
        let receiptKey = mode == .sandbox ? "receipt" : "transactionId"
        guard result[receiptKey] as? String == String(transaction.id),
              let state = result["state"] as? String, ["PURCHASED", "REVOKED"].contains(state) else { return false }
        if mode == .production {
            guard let value = result["accountBinding"] as? String, UUID(uuidString: value) == binding else { return false }
        }
        notifyListeners("purchaseSettled", data: ["state": state])
        return true
    }
    @MainActor private func eligibleCredits(_ product: Product, _ session: [String: Any]) -> Int? {
        guard product.type == .consumable, product.priceFormatStyle.currencyCode == "AUD",
              let approved = session["products"] as? [[String: Any]],
              let match = approved.first(where: { $0["id"] as? String == product.id }),
              let credits = match["credits"] as? Int, credits > 0 else { return nil }
        guard config?.releaseProducts[product.id] == credits,
              product.price == Decimal(credits) / 100 else { return nil }
        return credits
    }
    @objc func capabilities(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                let mode = try await storeMode(), s = try await admitted(mode)
                var properties: [String: Any] = ["enabled": true, "environment": mode.rawValue, "member": s["member"]!, "accountBinding": s["accountBinding"]!]
                if mode == .sandbox, let balance = s["sandboxBalance"] as? Int, balance >= 0 {
                    properties["sandboxBalance"] = balance
                }
                call.resolve(properties)
            } catch { call.resolve(["enabled": false]) }
        }
    }
    @objc func products(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                guard await Storefront.current?.countryCode == "AUS" else { throw StorePurchaseCoordinator.Failure.unavailable }
                let s = try await admitted(storeMode())
                let available = try await coordinator?.products() ?? []
                let items: [[String: Any]] = available.compactMap { p in
                    guard let credits = eligibleCredits(p, s) else { return nil }
                    return ["id": p.id, "name": p.displayName, "price": p.displayPrice, "currency": "AUD", "credits": credits]
                }
                call.resolve(["products": items.sorted { ($0["credits"] as? Int ?? 0) < ($1["credits"] as? Int ?? 0) }])
            } catch { call.reject("App Store products are unavailable.") }
        }
    }
    @objc func purchase(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                guard await Storefront.current?.countryCode == "AUS" else { throw StorePurchaseCoordinator.Failure.unavailable }
                let s = try await admitted(storeMode())
                guard let id = call.getString("productId"), let binding = call.getString("accountBinding"),
                      s["accountBinding"] as? String == binding, let token = UUID(uuidString: binding),
                      let coordinator = coordinator,
                      let product = try await coordinator.products().first(where: { $0.id == id }),
                      eligibleCredits(product, s) != nil else { throw StorePurchaseCoordinator.Failure.unavailable }
                let state = try await coordinator.purchase(product, accountToken: token) { [weak self] transaction, signed in
                    guard let self = self else { return false }
                    return try await self.verify(transaction, signed)
                }
                call.resolve(["state": state])
            } catch { call.reject("Purchase not confirmed. Check purchases before trying again.") }
        }
    }
    @objc func reconcile(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                guard let coordinator = coordinator else { throw StorePurchaseCoordinator.Failure.unavailable }
                try await coordinator.recover { [weak self] transaction, signed in
                    guard let self = self else { return false }
                    return try await self.verify(transaction, signed)
                }
                call.resolve(["checked": true])
            } catch { call.reject("Some purchases still need verification. No extra purchase is required.") }
        }
    }
}
