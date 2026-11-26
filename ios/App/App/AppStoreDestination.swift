import Foundation
import StoreKit

struct AppStoreDestination {
    static let liveOrigin = "https://docked.com.au"
    static let reviewOrigin = "https://apple-review.docked.com.au"
    enum Store: Equatable { case production, sandbox, closed }
    let origin: String
    let store: Store
    let reviewOffline: Bool
    // Capacitor compares full URL prefixes. The trailing slash delimits the host.
    var navigationBase: String { origin + "/" }
    static let startPath = "app"

    struct Pin: Decodable { let origin, deploymentId: String }
    private struct BundleConfig: Decodable {
        struct Server: Decodable { let url: String; let cleartext: Bool }
        struct Plugins: Decodable {
            let DockedAppleBillingQA: Pin?
            let DockedAppleReleaseSandbox: Pin?
        }
        let server: Server
        let plugins: Plugins
    }
    struct ReceiptResult: Decodable { let environment, bundleId: String }
    private struct Proof: Decodable { let version: Int; let origin, deployment, environment: String }
    enum Failure: Error { case unavailable }

    private static func data(_ url: URL, body: Data? = nil) async throws -> Data {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil
        config.urlCache = nil
        let session = URLSession(configuration: config, delegate: NoBillingRedirects(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 12)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body = body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let (payload, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url == url,
              payload.count <= 4096 else { throw Failure.unavailable }
        return payload
    }
    static func resolve(refresh: Bool) async throws -> AppStoreDestination {
        guard let configURL = Bundle.main.url(forResource: "capacitor.config", withExtension: "json") else { throw Failure.unavailable }
        let config = try JSONDecoder().decode(BundleConfig.self, from: Data(contentsOf: configURL))
        guard !config.server.cleartext else { throw Failure.unavailable }
        let buildMode = Bundle.main.object(forInfoDictionaryKey: "DockedStoreKitMode") as? String
        #if DEBUG
        if buildMode == "preview-sandbox" {
            guard let pin = config.plugins.DockedAppleBillingQA, config.plugins.DockedAppleReleaseSandbox == nil,
                  let host = URLComponents(string: pin.origin)?.host, pin.origin == "https://" + host,
                  host.hasPrefix("docked-preview-"), host.hasSuffix("-briant-s-projects.vercel.app"),
                  pin.deploymentId.hasPrefix("dpl_"), config.server.url == pin.origin + "/app",
                  try await distribution(refresh: refresh) == .sandbox else { throw Failure.unavailable }
            return AppStoreDestination(origin: pin.origin, store: .sandbox, reviewOffline: false)
        }
        #endif
        guard config.plugins.DockedAppleBillingQA == nil, config.server.url == liveOrigin + "/app" else { throw Failure.unavailable }
        if buildMode != "app-store" {
            guard (buildMode ?? "").isEmpty, config.plugins.DockedAppleReleaseSandbox == nil else { throw Failure.unavailable }
            return AppStoreDestination(origin: liveOrigin, store: .closed, reviewOffline: false)
        }
        return try await select(try await distribution(refresh: refresh), pin: config.plugins.DockedAppleReleaseSandbox) { try await data($0) }
    }
    static func select(_ store: Store, pin: Pin?, read: (URL) async throws -> Data) async throws -> AppStoreDestination {
        if store == .production { return AppStoreDestination(origin: liveOrigin, store: store, reviewOffline: false) }
        guard store == .sandbox, let pin = pin, pin.origin == reviewOrigin,
              pin.deploymentId.hasPrefix("dpl_"),
              let url = URL(string: reviewOrigin + "/.well-known/docked-apple-review") else { throw Failure.unavailable }
        let proof = try JSONDecoder().decode(Proof.self, from: try await read(url))
        guard proof.version == 1, proof.environment == "sandbox", proof.origin == reviewOrigin,
              proof.deployment == pin.deploymentId else { throw Failure.unavailable }
        return AppStoreDestination(origin: reviewOrigin, store: .sandbox, reviewOffline: true)
    }
    private static func distribution(refresh: Bool) async throws -> Store {
        if #available(iOS 16.0, *) {
            let result: VerificationResult<AppTransaction>
            if refresh { result = try await AppTransaction.refresh() } else { result = try await AppTransaction.shared }
            guard case .verified(let app) = result, app.bundleID == Bundle.main.bundleIdentifier else { throw Failure.unavailable }
            switch app.environment {
            case .sandbox: return .sandbox
            case .production: return .production
            default: throw Failure.unavailable
            }
        }
        // iOS 15 has no AppTransaction. A receipt name is not evidence of which
        // store signed an install. The fixed endpoint checks the receipt with Apple.
        if refresh { try await LegacyReceiptRefresh().perform() }
        guard let receiptURL = Bundle.main.appStoreReceiptURL,
              let receipt = try? Data(contentsOf: receiptURL), !receipt.isEmpty, receipt.count <= 500_000,
              let endpoint = URL(string: liveOrigin + "/api/store/apple/app-receipt") else { throw Failure.unavailable }
        let body = try JSONEncoder().encode(["receiptData": receipt.base64EncodedString()])
        let result = try JSONDecoder().decode(ReceiptResult.self, from: try await data(endpoint, body: body))
        guard result.bundleId == Bundle.main.bundleIdentifier else { throw Failure.unavailable }
        switch result.environment {
        case "Sandbox": return .sandbox
        case "Production": return .production
        default: throw Failure.unavailable
        }
    }
}

final class NoBillingRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private final class LegacyReceiptRefresh: NSObject, SKRequestDelegate {
    private var continuation: CheckedContinuation<Void, Error>?
    private var request: SKReceiptRefreshRequest?
    func perform() async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            self.continuation = continuation
            let request = SKReceiptRefreshRequest()
            self.request = request
            request.delegate = self
            request.start()
        }
    }
    func requestDidFinish(_ request: SKRequest) { finish(.success(())) }
    func request(_ request: SKRequest, didFailWithError error: Error) { finish(.failure(error)) }
    private func finish(_ result: Result<Void, Error>) {
        continuation?.resume(with: result)
        continuation = nil
        request = nil
    }
}
