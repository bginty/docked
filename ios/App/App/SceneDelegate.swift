import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var store: AppStoreDestination.Store?
    private var pendingLink: (() -> Void)?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let startup = StoreStartupViewController()
        window?.rootViewController = startup
        window?.makeKeyAndVisible()
        startup.onReady = { [weak self] destination in
            guard let self else { return }
            self.store = destination.store
            self.window?.rootViewController = DockedBridgeViewController(destination: destination)
            if destination.store != .sandbox {
                SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
                self.pendingLink?()
            }
            self.pendingLink = nil
        }
        startup.start(refresh: false)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        forwardProductionLink { SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        forwardProductionLink { SceneDelegateProxy.shared.scene(scene, continue: userActivity) }
    }
    private func forwardProductionLink(_ action: @escaping () -> Void) {
        guard let store else { pendingLink = action; return }
        if store != .sandbox { action() }
    }
}

@MainActor private final class StoreStartupViewController: UIViewController {
    var onReady: ((AppStoreDestination) -> Void)?
    private let status = UILabel()
    private let retry = UIButton(type: .system)
    private let website = UIButton(type: .system)
    private var checking = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.03, green: 0.06, blue: 0.12, alpha: 1)
        status.textAlignment = .center
        status.numberOfLines = 0
        status.font = .preferredFont(forTextStyle: .headline)
        status.adjustsFontForContentSizeCategory = true
        status.textColor = .white
        retry.setTitle("Check App Store connection again", for: .normal)
        retry.addTarget(self, action: #selector(retryTapped), for: .touchUpInside)
        website.setTitle("Open Dynasty Deck’s website", for: .normal)
        website.addTarget(self, action: #selector(openWebsite), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [status, retry, website])
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -24),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor)
        ])
    }
    func start(refresh: Bool) {
        guard !checking else { return }
        loadViewIfNeeded()
        retry.isHidden = true
        website.isHidden = true
        checking = true
        status.text = "Opening Dynasty Deck…"
        Task {
            defer { self.checking = false }
            do {
                let target = try await AppStoreDestination.resolve(refresh: refresh)
                self.onReady?(target)
                self.onReady = nil
            } catch {
                self.status.text = "Dynasty Deck couldn’t verify this installation with the App Store. Check your connection, or continue on the website."
                self.retry.isHidden = false
                self.website.isHidden = false
            }
        }
    }
    @objc private func retryTapped() { start(refresh: true) }
    @objc private func openWebsite() {
        // A separate browser has no app session or receipt.
        guard let url = URL(string: AppStoreDestination.liveOrigin + "/") else { return }
        UIApplication.shared.open(url)
    }
}
