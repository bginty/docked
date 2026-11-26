import StoreKit
import StoreKitTest
import XCTest

final class StorePurchaseTests: XCTestCase {
    func testMemberNavigationStaysWithinTheSelectedStoreOrigin() throws {
        for (origin, store) in [(AppStoreDestination.reviewOrigin, AppStoreDestination.Store.sandbox),
                                (AppStoreDestination.liveOrigin, .production)] {
            let destination = AppStoreDestination(origin: origin, store: store, reviewOffline: store == .sandbox)
            let base = try XCTUnwrap(URL(string: destination.navigationBase))
            XCTAssertEqual(base.appendingPathComponent(AppStoreDestination.startPath).absoluteString, origin + "/app")
            for path in ["/app/login", "/fantasy/play", "/fantasy/profile", "/fantasy/test-wallet", "/fantasy/cards"] {
                XCTAssertTrue((origin + path).hasPrefix(base.absoluteString))
            }
            let other = store == .sandbox ? AppStoreDestination.liveOrigin : AppStoreDestination.reviewOrigin
            for external in [other + "/app", origin + ".example.org/app", origin + "@example.org/app",
                             origin + ":8443/app", origin.replacingOccurrences(of: "https://", with: "http://") + "/app"] {
                XCTAssertFalse(external.hasPrefix(base.absoluteString))
            }
        }
    }
    func testProductionDoesNotContactSandboxAndUnknownEnvironmentCannotSelectWallet() async throws {
        let live = try await AppStoreDestination.select(.production, pin: nil) { _ in
            XCTFail("Production should work without Sandbox availability"); return Data()
        }
        XCTAssertEqual(live.origin, "https://docked.com.au")
        XCTAssertFalse(live.reviewOffline)
        for store in [AppStoreDestination.Store.closed, .sandbox] {
            do {
                _ = try await AppStoreDestination.select(store, pin: nil) { _ in XCTFail(); return Data() }
                XCTFail("Missing proof cannot fall back to a commercial wallet")
            } catch AppStoreDestination.Failure.unavailable {}
        }
    }
    func testSandboxUsesOnlyMatchingPinnedReleaseDeployment() async throws {
        let origin = "https://apple-review.docked.com.au"
        let pin = AppStoreDestination.Pin(origin: origin, deploymentId: "dpl_fixture")
        func proof(_ id: String) throws -> Data {
            try JSONSerialization.data(withJSONObject: ["version": 1, "environment": "sandbox", "origin": origin, "deployment": id])
        }
        let chosen = try await AppStoreDestination.select(.sandbox, pin: pin) { url in
            XCTAssertEqual(url.absoluteString, origin + "/.well-known/docked-apple-review")
            return try proof("dpl_fixture")
        }
        XCTAssertEqual(chosen.origin, origin)
        XCTAssertTrue(chosen.reviewOffline)
        do {
            _ = try await AppStoreDestination.select(.sandbox, pin: pin) { _ in try proof("dpl_other") }
            XCTFail("Rotated test host must fail closed")
        } catch AppStoreDestination.Failure.unavailable {}
        do {
            _ = try await AppStoreDestination.select(.sandbox, pin: .init(origin: "https://docked.com.au", deploymentId: pin.deploymentId)) { _ in
                XCTFail(); return Data()
            }
            XCTFail("Sandbox cannot use the live host")
        } catch AppStoreDestination.Failure.unavailable {}
    }
    @MainActor
    func testAustralianOffersAndAccountBoundRecoveryAfterServerOutage() async throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "Credits", withExtension: "storekit"))
        let session = try SKTestSession(contentsOf: url)
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
        session.storefront = "AUS"
        session.locale = Locale(identifier: "en_AU")
        defer { session.clearTransactions() }

        let prices: [String: Decimal] = [
            "au.com.docked.credits700.v1": 7, "au.com.docked.credits1900.v1": 19,
            "au.com.docked.credits4900.v1": 49, "au.com.docked.credits9900.v1": 99
        ]
        let coordinator = StorePurchaseCoordinator(approvedProducts: Set(prices.keys))
        let products = try await coordinator.products()
        XCTAssertEqual(Set(products.map(\.id)), Set(prices.keys))
        for p in products {
            XCTAssertEqual(p.type, .consumable)
            XCTAssertEqual(p.price, prices[p.id])
            XCTAssertEqual(p.priceFormatStyle.currencyCode, "AUD")
            XCTAssertFalse(p.displayPrice.isEmpty)
        }
        let smallest = try XCTUnwrap(products.first { $0.id == "au.com.docked.credits700.v1" })
        let account = UUID(), otherAccount = UUID()
        var paidID: UInt64?
        do {
            _ = try await coordinator.purchase(smallest, accountToken: account) { txn, signed in
                XCTAssertEqual(txn.appAccountToken, account)
                XCTAssertEqual(txn.productID, smallest.id)
                XCTAssertFalse(signed.isEmpty)
                paidID = txn.id
                return false // Server has not acknowledged any durable grant.
            }
            XCTFail("Unacknowledged purchase must remain unfinished")
        } catch StorePurchaseCoordinator.Failure.serverNotFulfilled { }
        let expectedID = try XCTUnwrap(paidID)
        do {
            try await coordinator.recover { txn, _ in txn.appAccountToken == otherAccount }
            XCTFail("A different signed-in member must not finish this transaction")
        } catch StorePurchaseCoordinator.Failure.serverNotFulfilled { }
        var recovered: [UInt64] = []
        try await coordinator.recover { txn, signed in
            XCTAssertFalse(signed.isEmpty)
            guard txn.appAccountToken == account, txn.id == expectedID else { return false }
            recovered.append(txn.id)
            return true // Successful simulated server grant for this receipt only.
        }
        XCTAssertEqual(recovered, [expectedID])
        try await coordinator.recover { _, _ in
            XCTFail("A finished consumable must not reappear as unfinished")
            return false
        }
    }
}
