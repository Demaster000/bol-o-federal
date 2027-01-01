import { Link, useLocation } from "react-router-dom";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import PageTitle from "@/components/PageTitle";
import { Button } from "@/components/ui/button";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <PageTitle title="Página não encontrada" text="O endereço pode ter mudado." />
      <main className="container mx-auto max-w-4xl flex-1 px-4 py-8"><Button asChild size="lg"><Link to="/">Ver bolões abertos</Link></Button></main>
      <Footer />
    </div>
  );
};

export default NotFound;
