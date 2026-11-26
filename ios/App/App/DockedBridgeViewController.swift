import Capacitor
import WebKit

class DockedBridgeViewController: CAPBridgeViewController {
    private let destination: AppStoreDestination

    init(destination: AppStoreDestination) {
        self.destination = destination
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { return nil }

    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        descriptor.serverURL = destination.navigationBase
        descriptor.appStartPath = AppStoreDestination.startPath
        if destination.reviewOffline { descriptor.errorPath = "sandbox-offline.html" }
        return descriptor
    }
    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        if destination.store == .sandbox {
            if #available(iOS 17.0, *) {
                // A named Sandbox store never imports Production's cookies or local storage.
                configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "7e3ea42b-c3c7-4fae-b566-239e346642b9")!)
            } else {
                configuration.websiteDataStore = .nonPersistent()
            }
        }
        return configuration
    }
    override func capacitorDidLoad() {
        let plugin = DockedAppleBillingPlugin()
        plugin.destination = destination
        bridge?.registerPluginInstance(plugin)
    }
}
