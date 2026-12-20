import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Array;
import java.net.InetAddress;
import java.net.InetSocketAddress;

public final class LoopbackDynamoDB {

    private static final String HOST = "127.0.0.1";

    public static void main(String[] args) throws Exception {

        Class<?> runner = Class.forName(
            "software.amazon.dynamodb.services.local.main.ServerRunner"
        );

        Method factory = runner.getMethod(
            "createServerFromCommandLineArgs",
            String[].class
        );

        Object proxy = factory.invoke(
            null,
            (Object) args
        );

        if (proxy == null) {
            throw new IllegalStateException(
                "Database server factory returned null"
            );
        }

        Field serverField =
            proxy.getClass().getDeclaredField("server");

        serverField.setAccessible(true);

        Object server = serverField.get(proxy);

        if (server == null) {
            throw new IllegalStateException(
                "Embedded server unavailable"
            );
        }

        Method getConnectors =
            server.getClass().getMethod("getConnectors");

        Object connectors = getConnectors.invoke(server);

        int count = Array.getLength(connectors);

        if (count != 1) {
            throw new IllegalStateException(
                "Expected exactly one database connector"
            );
        }

        Object connector = Array.get(connectors, 0);

        Method setHost = connector.getClass().getMethod(
            "setHost",
            String.class
        );

        Method getHost =
            connector.getClass().getMethod("getHost");

        Method getPort =
            connector.getClass().getMethod("getPort");

        Method isStarted =
            server.getClass().getMethod("isStarted");

        if (Boolean.TRUE.equals(isStarted.invoke(server))) {
            throw new IllegalStateException(
                "Database server already started"
            );
        }

        setHost.invoke(connector, HOST);

        if (!HOST.equals(getHost.invoke(connector))) {
            throw new IllegalStateException(
                "Loopback binding configuration failed"
            );
        }

        int port = ((Number) getPort.invoke(connector))
            .intValue();

        if (port != 8000) {
            throw new IllegalStateException(
                "Unexpected database port: " + port
            );
        }

        if (!InetAddress.getByName(HOST).isLoopbackAddress()) {
            throw new IllegalStateException(
                "Database address is not loopback"
            );
        }

        Method stop = proxy.getClass().getMethod("stop");

        Runtime.getRuntime().addShutdownHook(
            new Thread(() -> {
                try {
                    stop.invoke(proxy);
                } catch (Exception error) {
                    System.err.println(
                        "[RailAware] Database shutdown failed"
                    );
                }
            })
        );

        System.out.println(
            "[RailAware] Database connector configured: "
            + HOST + ":" + port
        );

        server.getClass().getMethod("start").invoke(server);

        if (!Boolean.TRUE.equals(isStarted.invoke(server))) {
            throw new IllegalStateException(
                "Database server failed to start"
            );
        }

        if (!HOST.equals(getHost.invoke(connector))) {
            stop.invoke(proxy);

            throw new IllegalStateException(
                "Database connector host changed"
            );
        }

        System.out.println(
            "[RailAware] Loopback database server started"
        );

        server.getClass().getMethod("join").invoke(server);
    }
}