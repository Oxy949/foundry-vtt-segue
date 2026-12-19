import { SegueManager } from './SegueManager';
import { ConfigurationManager } from "./ConfigurationManager";
import { MODULE_ID, MODULE_NAME } from './constants';
import { injectSceneConfig } from './injectSceneConfig';
import { getSceneFromLi } from './util/ui';

let segueSocket: ReturnType<typeof window.socketlib.registerModule>;

function getScene(scene: string | Scene): Scene | undefined {
    if (typeof scene !== "string") {
        return scene;
    }

    return game.scenes?.get(scene) ?? (game.scenes as any)?.getName?.(scene);
}

async function startSegue(sceneOrId: string | Scene, options: SegueStartOptions = {}): Promise<void> {
    if (!game.user?.isGM) {
        ui.notifications.error(game.i18n.localize("SEGUE.Notifications.GMOnly"));
        return;
    }

    const scene = getScene(sceneOrId);

    if (!scene) {
        ui.notifications.error(game.i18n.localize("SEGUE.Notifications.SceneNotFound"));
        return;
    }

    const sceneConfig = ConfigurationManager.getSceneConfiguration(scene);

    if (!options.force && !sceneConfig.enabled) {
        ui.notifications.info(game.i18n.localize("SEGUE.Notifications.SegueNotEnabled"));
        return;
    }

    if (segueSocket) {
        await segueSocket.executeForEveryone("startSegue", scene.id);
    } else {
        console.error(`${MODULE_NAME} | segueSocket failed to intialize`);
        ui.notifications.error(game.i18n.localize("SEGUE.Notifications.SocketUnavailable"));
    }
}

/** Return true once a targeted transition has been dispatched. */
async function pullUsers(
    sceneOrId: string | Scene,
    userIds: string[],
    options: SegueStartOptions = {}
): Promise<boolean> {
    if (!game.user?.isGM || !segueSocket) return false;

    const scene = getScene(sceneOrId);
    if (!scene?.id) return false;
    if (!options.force && !ConfigurationManager.getSceneConfiguration(scene).enabled) return false;

    const players = [...new Set(userIds)].filter(id => {
        const user = game.users?.get(id);
        return user?.active && !user.isGM;
    });
    if (!players.length) return false;

    await segueSocket.executeForUsers("viewWithSegue", players, scene.id);
    return true;
}

function getSceneConfiguration(sceneOrId: string | Scene) {
    const scene = getScene(sceneOrId);
    return scene ? ConfigurationManager.getSceneConfiguration(scene) : undefined;
}

function registerApi(): void {
    game.segue = {
        start: startSegue,
        execute: startSegue,
        pullUsers,
        getSceneConfiguration
    };
}

Hooks.once('init', () => {
    // CONFIG.debug.hooks = true;

    // ===============================================================================================
    // #region socketlib Init
    // ===============================================================================================

    segueSocket = window.socketlib.registerModule(MODULE_ID);
    // console.log(`${MODULE_NAME} | initialized socketlib for module: ${MODULE_ID}`);

    registerApi();

    segueSocket.register("viewWithSegue", async function (this: SocketContext, sceneId: string) {
        // Socketlib supplies the sender ID independently of the scene argument.
        if (game.user?.isGM || !game.users?.get(this.socketdata.userId)?.isGM) return;

        const scene = game.scenes?.get(sceneId);
        if (!scene || canvas.scene?.id === scene.id) return;

        const config = ConfigurationManager.getSceneConfiguration(scene);
        await SegueManager.executeFullSegue(scene, config, "view");
    });

    segueSocket.register("startSegue", async (sceneId: string) => {
        // console.log(`${MODULE_NAME} | socketlib received 'startSegue' for scene ID: ${sceneId}`);
        const scene = game.scenes?.get(sceneId);

        if (!scene) {
            console.warn(`${MODULE_NAME} | Socketlib: Could not find scene with ID ${sceneId}`);
            return;
        }

        // prevent segue if the scene is already active
        // notifies the GM only. clients/players will be unaware of anything happening
        if (canvas.scene?.id === scene.id) {
            if (game.user?.isGM) {
                ui.notifications.info(game.i18n.format("SEGUE.Notifications.AlreadyViewing", { scene: scene.name }));
            }
            return;
        }

        // retrieve config on the receiving client
        const sceneConfig = ConfigurationManager.getSceneConfiguration(scene);

        // check if segue is enabled for the gm for this scene
        // const disableSegueForGM = game.settings.get(MODULE_ID, "disableSegueForGM");

        // TODO: future release (maybe)
        // if segue is not enabled for the gm, notify the GM and return for all clients and GM
        // if (game.user?.isGM && disableSegueForGM) {
        //     ui.notifications.info(`${MODULE_NAME} | Players are now viewing the segue...`);
        //     await scene.activate();
        // } else {
        // execute segue only if it's enabled for the scene
        await SegueManager.executeFullSegue(scene, {
            displayText: sceneConfig.displayText,
            fadeOutDuration: sceneConfig.fadeOutDuration,
            textDisplayDuration: sceneConfig.textDisplayDuration,
            fadeInDuration: sceneConfig.fadeInDuration,
            textSize: sceneConfig.textSize,
            textColor: sceneConfig.textColor,
            fontFamily: sceneConfig.fontFamily,
            textFadeInDuration: sceneConfig.textFadeInDuration,
            textFadeOutDuration: sceneConfig.textFadeOutDuration
        });
        // }
    });

    // ===============================================================================================
    // #endregion Socketlib Init
    // ===============================================================================================

    // register global module settings
    ConfigurationManager.registerSettings();

    // preload template
    foundry.applications.handlebars.loadTemplates([
        `modules/${MODULE_ID}/templates/scene-config.hbs`
    ]);
});

Hooks.once('ready', () => {
    const segueVersion = game.modules.get(MODULE_ID)?.version ?? "unknown";
    console.log(`%c🎬 ${MODULE_NAME} | ${segueVersion} Ready`, "color: orange; font-weight: bold;");

    registerApi();
    
    // injects new Segue tab and content into scene configuration menu
    injectSceneConfig();
});

Hooks.on('getSceneContextOptions', (directory: unknown, options: ContextMenuEntry[]) => {
    // console.log(`%c${MODULE_NAME} | getSceneContextOptions hook fired`, "color: green; font-weight: bold;");
    // console.log(`${MODULE_NAME} | hook parameters:`, { directory, options });

    options.push({
        name: "SEGUE.ContextMenu",
        label: "SEGUE.ContextMenu",
        icon: '<i class="fas fa-film"></i>',
        condition: () => {
            return game.user?.isGM ?? false;
        },
        callback: async (li: JQuery | HTMLElement) => {
            const scene = getSceneFromLi(li);

            if (!scene) {
                // console.error(`${MODULE_NAME} | context menu callback: could not find scene.`);
                ui.notifications.error(game.i18n.localize("SEGUE.Notifications.SceneNotFound"));
                return;
            }

            await startSegue(scene);
        }
    });

    return options;
});
