import UIKit
import WebKit
import Capacitor

class DiabloBridgeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView = self.webView else { return }
        webView.scrollView.maximumZoomScale = 1.0
        webView.scrollView.minimumZoomScale = 1.0
        webView.allowsBackForwardNavigationGestures = true
        webView.configuration.userContentController.add(self, name: "diabloNative")

        let home = "window.__DWL_APP_HOME='capacitor://localhost/index.html';"
        let inject = (try? String(contentsOfFile: Bundle.main.path(forResource: "inject-site", ofType: "js") ?? "", encoding: .utf8))
            ?? (try? String(contentsOf: Bundle.main.bundleURL.appendingPathComponent("public/js/inject-site.js"), encoding: .utf8))
            ?? ""
        let source = home + inject
        let script = WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        webView.configuration.userContentController.addUserScript(script)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "diabloNative" else { return }
        if let payload = message.body as? [String: Any],
           let action = payload["action"] as? String,
           action == "syncTown" {
            WidgetBridge.saveTown(payload["townId"] as? String ?? "moraga")
            return
        }
        if let urlString = message.body as? String, let url = URL(string: urlString) {
            UIApplication.shared.open(url)
        }
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = DiabloBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
